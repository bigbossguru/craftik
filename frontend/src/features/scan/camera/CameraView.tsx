"use client";

import { Camera, Flashlight, FlashlightOff, ImagePlus, RotateCcw, Zap, ZapOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import type { AddPhotos } from "../PhotoToPdf";
import type { Corners, DocumentType } from "../scanState";
import { createAutoShoot } from "./autoshoot";
import {
  fillLightFor,
  flashModesFor,
  FLASH_LABELS,
  focusPoint,
  nextFlashMode,
  parseCaps,
  videoConstraints,
  type CameraCaps,
  type FlashMode,
  type FocusPoint,
} from "./capture";
import type { DetectReply, DetectRequest } from "./detect.worker";

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";
const DETECT_WIDTH = 480;
const DETECT_EVERY_MS = 120;

type Shot = { file: File; url: string; corners: Corners | null };
type Status = "starting" | "live" | "unavailable";

const NO_CAPS: CameraCaps = { torch: false, flashModes: [], continuousFocus: false, tapFocus: false };

/** Continuous autofocus, aimed at a point of the picture when one is given. */
function applyFocus(track: MediaStreamTrack, point?: FocusPoint): Promise<void> {
  const set: Record<string, unknown> = { focusMode: "continuous" };
  if (point) set.pointsOfInterest = [point];
  return track.applyConstraints({ advanced: [set] } as unknown as MediaTrackConstraints);
}

/** The «Снять камерой» button and the full-screen camera it opens. */
export function CameraCapture({ onPhotos, documentType }: { onPhotos: AddPhotos; documentType: DocumentType }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="lg" className="w-full sm:w-auto" onClick={() => setOpen(true)}>
        <Camera aria-hidden /> Снять камерой
      </Button>
      {open && (
        <CameraView
          documentType={documentType}
          onDone={(files, found) => {
            setOpen(false);
            if (files.length) onPhotos(files, found);
          }}
        />
      )}
    </>
  );
}


function CameraView({ onDone, documentType }: { onDone: AddPhotos; documentType: DocumentType }) {
  const supported = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  const [status, setStatus] = useState<Status>(supported ? "starting" : "unavailable");
  const [corners, setCorners] = useState<Corners | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [detector, setDetector] = useState<"loading" | "ready" | "failed">("loading");
  const [auto, setAuto] = useState(true);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [shutter, setShutter] = useState(0);
  const [size, setSize] = useState<[number, number] | null>(null);
  const [flashMode, setFlashMode] = useState<FlashMode>("off");
  const [flashModes, setFlashModes] = useState<FlashMode[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [focusRing, setFocusRing] = useState<{ left: number; top: number; key: number } | null>(null);

  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const autoRef = useRef(auto);
  const shotsRef = useRef(shots);
  const flashRef = useRef(flashMode);
  const capsRef = useRef<CameraCaps>(NO_CAPS);
  const photoRef = useRef<ImageCapture | null>(null);
  const photoModesRef = useRef<FillLightMode[] | undefined>(undefined);
  const capturingRef = useRef(false);
  useEffect(() => {
    autoRef.current = auto;
    shotsRef.current = shots;
    flashRef.current = flashMode;
  });

  useEffect(() => {
    if (!focusRing) return;
    const hide = setTimeout(() => setFocusRing(null), 1200);
    return () => clearTimeout(hide);
  }, [focusRing]);

  useEffect(() => {
    if (!notice) return;
    const hide = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(hide);
  }, [notice]);

  const addShot = (blob: Blob, found: Corners | null) => {
    const n = shotsRef.current.length + 1;
    const file = new File([blob], `Снимок ${n}.jpg`, { type: "image/jpeg" });
    setShots((s) => [...s, { file, url: URL.createObjectURL(file), corners: found }]);
    setShutter((f) => f + 1);
  };

  /** Grab the current video frame at full resolution. */
  const fromVideo = (found: Corners | null) => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    canvas.toBlob((blob) => blob && addShot(blob, found), "image/jpeg", 0.92);
  };

  /** A real photo from the sensor (full resolution, autofocus, flash) where the browser can;
   * a video frame otherwise — a video frame is what made the pictures look soft.
   * A sensor photo is framed differently from the video (usually 4:3 against 16:9), so the
   * viewfinder's corners do not fit it: the server looks for the sheet on the photo itself. */
  const capture = async (found: Corners | null) => {
    if (capturingRef.current) return;
    capturingRef.current = true;
    try {
      const photo = photoRef.current;
      if (photo) {
        const want = fillLightFor(flashRef.current);
        try {
          const settings: PhotoSettings = {};
          if (!photoModesRef.current?.length || photoModesRef.current.includes(want)) {
            settings.fillLightMode = want;
          }
          addShot(await photo.takePhoto(settings), null);
          return;
        } catch {
          try {
            // The flash mode may be one this camera does not accept: retry without settings.
            addShot(await photo.takePhoto(), null);
            if (want !== "off") {
              setFlashModes(null);
              setFlashMode("off");
              setNotice("Вспышка недоступна в этом браузере");
            }
            return;
          } catch {
            // Fall through to the video frame.
          }
        }
      }
      fromVideo(found);
    } finally {
      capturingRef.current = false;
    }
  };
  const captureRef = useRef(capture);
  useEffect(() => {
    captureRef.current = capture;
  });

  // Camera stream, live detection and auto-shoot.
  useEffect(() => {
    if (!supported) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let pending = true; // until OpenCV is loaded in the worker
    let latest: Corners | null = null;
    const autoShoot = createAutoShoot(documentType);
    const worker = new Worker(new URL("./detect.worker.ts", import.meta.url), { type: "module" });
    const small = document.createElement("canvas");

    worker.onmessage = (e: MessageEvent<DetectReply>) => {
      const reply = e.data;
      if ("ready" in reply) {
        pending = false;
        return setDetector("ready");
      }
      if ("failed" in reply) return setDetector("failed");
      pending = false;
      latest = reply.frame.corners;
      setCorners(latest);
      const decision = autoShoot.update(reply.frame, performance.now());
      setHint(decision.hint);
      if (decision.shoot && autoRef.current) void captureRef.current(latest);
    };
    worker.onerror = () => setDetector("failed");

    navigator.mediaDevices
      .getUserMedia(videoConstraints())
      .then(async (s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play().catch(() => {});
        setSize([v.videoWidth, v.videoHeight]);
        track.current = s.getVideoTracks()[0] as MediaStreamTrack;
        const caps = parseCaps(track.current.getCapabilities?.());
        capsRef.current = caps;
        if (caps.torch) setTorch(false);
        if (caps.continuousFocus) void applyFocus(track.current).catch(() => undefined);
        if (typeof ImageCapture !== "undefined") {
          try {
            const photo = new ImageCapture(track.current);
            const reported = await Promise.race([
              photo.getPhotoCapabilities(),
              new Promise<null>((done) => setTimeout(() => done(null), 1500)),
            ]);
            if (stopped) return;
            photoRef.current = photo;
            photoModesRef.current = reported?.fillLightMode;
            const modes = flashModesFor(reported?.fillLightMode);
            if (modes.length) setFlashModes(modes);
          } catch {
            // No still photography on this camera: capture falls back to video frames.
          }
        }
        setStatus("live");
        timer = setInterval(() => {
          if (pending || !v.videoWidth) return;
          small.width = DETECT_WIDTH;
          small.height = Math.round((DETECT_WIDTH * v.videoHeight) / v.videoWidth);
          const ctx = small.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(v, 0, 0, small.width, small.height);
          const image = ctx.getImageData(0, 0, small.width, small.height);
          pending = true;
          worker.postMessage({ image, documentType } satisfies DetectRequest, [image.data.buffer]);
        }, DETECT_EVERY_MS);
      })
      .catch(() => {
        if (!stopped) setStatus("unavailable");
      });

    return () => {
      stopped = true;
      clearInterval(timer);
      worker.terminate();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [supported, documentType]);

  // Object URLs of the thumbnails live as long as the camera does.
  useEffect(() => () => shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url)), []);

  const finish = () => onDone(
    shots.map((s) => s.file),
    // A video frame keeps the sheet the viewfinder saw; for the rest the server looks for it.
    // Cards and passports always go to the server: the quick outline cuts their rounded corners.
    shots.map((s) => (documentType === "document" && s.corners) || undefined),
  );

  const switchTorch = () => {
    const next = !torch;
    track.current
      ?.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] })
      .then(() => setTorch(next), () => setTorch(null));
  };

  const cycleFlash = () => setFlashMode((m) => nextFlashMode(m, flashModes ?? []));

  /** Tap the picture to focus there; the ring shows where the camera will look. */
  const tapFocus = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button,label,input")) return;
    const v = video.current;
    if (!v || !size) return;
    const rect = v.getBoundingClientRect();
    const point = focusPoint(e.clientX, e.clientY, rect, { width: size[0], height: size[1] });
    if (!point) return;
    setFocusRing({ left: e.clientX - rect.left, top: e.clientY - rect.top, key: Date.now() });
    const t = track.current;
    const caps = capsRef.current;
    if (!t) return;
    if (caps.tapFocus) {
      void applyFocus(t, point).catch(() => {
        if (caps.continuousFocus) void applyFocus(t).catch(() => undefined);
      });
    } else if (caps.continuousFocus) {
      void applyFocus(t).catch(() => undefined);
    }
  };

  const retake = () =>
    setShots((s) => {
      const last = s.at(-1);
      if (last) URL.revokeObjectURL(last.url);
      return s.slice(0, -1);
    });

  const last = shots.at(-1);
  const message =
    notice ? notice : detector === "failed" ? "Автоснимок недоступен — снимайте кнопкой" : detector === "loading" ? "Готовлю камеру…" : hint;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Камера"
      className="fixed inset-x-0 top-0 z-50 flex h-dvh flex-col bg-black text-white"
      onKeyDown={(e) => e.key === "Escape" && finish()}
    >
      {status === "unavailable" ? (
        <div className="m-auto flex max-w-sm flex-col items-center gap-4 p-6 text-center">
          <Camera className="size-10 text-white/60" aria-hidden />
          <p className="text-lg font-medium">Камера недоступна</p>
          <p className="text-sm text-white/70">
            Браузер не дал доступ к камере. Разрешите его в настройках сайта или выберите готовые фото.
          </p>
          <label className="bg-stamp hover:bg-stamp/90 inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg px-5 font-medium">
            <ImagePlus className="size-5" aria-hidden /> Выбрать из галереи
            <input
              type="file"
              multiple
              accept={ACCEPT}
              className="sr-only"
              aria-label="Выбрать из галереи"
              onChange={(e) => onDone(Array.from(e.target.files ?? []))}
            />
          </label>
          <Button variant="ghost" className="text-white hover:bg-white/10 hover:text-white" onClick={finish}>
            Закрыть
          </Button>
        </div>
      ) : (
        <>
          <div className="relative min-h-0 flex-1" onPointerDown={tapFocus}>
            <video ref={video} muted playsInline className="absolute inset-0 h-full w-full object-contain" />
            {size && corners && (
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full"
                viewBox={`0 0 ${size[0]} ${size[1]}`}
                preserveAspectRatio="xMidYMid meet"
                aria-hidden
              >
                <polygon
                  points={corners.map(([x, y]) => `${x * size[0]},${y * size[1]}`).join(" ")}
                  fill="rgb(47 91 234 / 0.18)"
                  stroke="#2f5bea"
                  strokeWidth={3}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            {focusRing && (
              <div
                key={focusRing.key}
                aria-hidden
                className="border-stamp pointer-events-none absolute size-16 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] bg-white/10"
                style={{ left: focusRing.left, top: focusRing.top }}
              />
            )}
            {shutter > 0 && <div key={shutter} className="animate-shutter pointer-events-none absolute inset-0 bg-white" />}
            {message && (
              <p
                role="status"
                className="absolute inset-x-0 top-16 mx-auto w-fit max-w-[90%] rounded-full bg-black/60 px-4 py-1.5 text-center text-sm"
              >
                {message}
              </p>
            )}
            <label className="absolute top-3 left-3 flex h-11 items-center gap-2 rounded-full bg-black/50 px-3 text-sm">
              <input
                type="checkbox"
                checked={auto && detector === "ready"}
                disabled={detector !== "ready"}
                onChange={(e) => setAuto(e.target.checked)}
                className="accent-stamp size-4"
              />
              Автоснимок
            </label>
            <div className="absolute top-3 right-3 flex gap-2">
              {flashModes && (
                <button
                  type="button"
                  aria-label={`Вспышка: ${FLASH_LABELS[flashMode].toLowerCase()}. Нажмите, чтобы изменить`}
                  aria-pressed={flashMode !== "off"}
                  onClick={cycleFlash}
                  className="flex h-11 items-center gap-1.5 rounded-full bg-black/50 px-3 text-sm"
                >
                  {flashMode === "off" ? (
                    <ZapOff className="size-5" aria-hidden />
                  ) : (
                    <Zap className="size-5" aria-hidden />
                  )}
                  {FLASH_LABELS[flashMode]}
                </button>
              )}
              {torch !== null && (
                <button
                  type="button"
                  aria-label={torch ? "Выключить фонарик" : "Включить фонарик"}
                  aria-pressed={torch}
                  onClick={switchTorch}
                  className="grid size-11 place-items-center rounded-full bg-black/50"
                >
                  {torch ? <Flashlight className="size-5" /> : <FlashlightOff className="size-5" />}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 items-center gap-2 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center gap-2">
              {last ? (
                <>
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={last.url} alt="Последний снимок" className="size-12 rounded-md border border-white/40 object-cover" />
                    <span className="bg-stamp absolute -top-2 -right-2 grid size-5 place-items-center rounded-full text-xs font-semibold">
                      {shots.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={retake}
                    aria-label="Переснять последний"
                    className="grid size-10 place-items-center rounded-full bg-white/10"
                  >
                    <RotateCcw className="size-5" />
                  </button>
                </>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="Сделать снимок"
              disabled={status !== "live"}
              onClick={() => void capture(corners)}
              className="mx-auto grid size-18 place-items-center rounded-full border-4 border-white transition active:scale-95 disabled:opacity-40"
            >
              <span className="size-14 rounded-full bg-white" />
            </button>
            <Button size="lg" className="bg-stamp hover:bg-stamp/90 justify-self-end" onClick={finish}>
              {shots.length ? `Готово (${shots.length})` : "Закрыть"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
