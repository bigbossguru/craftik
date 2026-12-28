"use client";

import { Camera, Flashlight, FlashlightOff, ImagePlus, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import type { AddPhotos } from "../PhotoToPdf";
import type { Corners, DocumentType } from "../scanState";
import { createAutoShoot } from "./autoshoot";
import type { DetectReply, DetectRequest } from "./detect.worker";

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";
const DETECT_WIDTH = 480;
const DETECT_EVERY_MS = 120;

type Shot = { file: File; url: string; corners: Corners | null };
type Status = "starting" | "live" | "unavailable";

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
  const [flash, setFlash] = useState(0);
  const [size, setSize] = useState<[number, number] | null>(null);

  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const autoRef = useRef(auto);
  const shotsRef = useRef(shots);
  useEffect(() => {
    autoRef.current = auto;
    shotsRef.current = shots;
  });

  /** Grab the current video frame at full resolution. */
  const capture = (found: Corners | null) => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const n = shotsRef.current.length + 1;
        const file = new File([blob], `Снимок ${n}.jpg`, { type: "image/jpeg" });
        setShots((s) => [...s, { file, url: URL.createObjectURL(file), corners: found }]);
        setFlash((f) => f + 1);
      },
      "image/jpeg",
      0.92,
    );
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
      if (decision.shoot && autoRef.current) captureRef.current(latest);
    };
    worker.onerror = () => setDetector("failed");

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false,
      })
      .then(async (s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play().catch(() => {});
        setSize([v.videoWidth, v.videoHeight]);
        track.current = s.getVideoTracks()[0] as MediaStreamTrack;
        if ((track.current.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) setTorch(false);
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
    // A sheet the viewfinder saw skips detection on the server; otherwise the server looks for it.
    shots.map((s) => s.corners ?? undefined),
  );

  const switchTorch = () => {
    const next = !torch;
    track.current
      ?.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] })
      .then(() => setTorch(next), () => setTorch(null));
  };

  const retake = () =>
    setShots((s) => {
      const last = s.at(-1);
      if (last) URL.revokeObjectURL(last.url);
      return s.slice(0, -1);
    });

  const last = shots.at(-1);
  const message =
    detector === "failed" ? "Автоснимок недоступен — снимайте кнопкой" : detector === "loading" ? "Готовлю камеру…" : hint;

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
          <div className="relative min-h-0 flex-1">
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
            {flash > 0 && <div key={flash} className="animate-shutter pointer-events-none absolute inset-0 bg-white" />}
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
              onClick={() => capture(corners)}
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
