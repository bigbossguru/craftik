import { api, apiUrl, type FileOut } from "./client";
import { UploadError } from "@/shared/upload/errors";

type JobStatus = {
  status: "queued" | "running" | "done" | "failed";
  progress: number;
  result_file_id: string | null;
  error_code: string | null;
};

/** Start a server job, follow its progress over SSE and return the produced file. */
export async function runJob(
  start: () => Promise<{ data?: { job_id: string }; error?: unknown }>,
  onProgress: (fraction: number) => void = () => {},
): Promise<FileOut> {
  const { data, error } = await start();
  if (!data) throw new UploadError((error as { code?: string } | undefined)?.code ?? "network");

  const job = await new Promise<JobStatus>((resolve, reject) => {
    const events = new EventSource(apiUrl(`/api/v1/jobs/${data.job_id}/events`), {
      withCredentials: true,
    });
    events.addEventListener("status", (event) => {
      const status = JSON.parse((event as MessageEvent<string>).data) as JobStatus;
      onProgress(status.progress);
      if (status.status === "done" || status.status === "failed") {
        events.close();
        resolve(status);
      }
    });
    events.onerror = () => {
      // A brief drop (mobile network, tunnel) is retried by the browser itself, and the
      // server re-sends the current status on reconnect: fail only when it gives up.
      if (events.readyState === EventSource.CLOSED) reject(new UploadError("network"));
    };
  });
  if (job.status === "failed" || !job.result_file_id) {
    throw new UploadError(job.error_code ?? "internal_error");
  }
  const meta = await api.GET("/api/v1/files/{file_id}/meta", {
    params: { path: { file_id: job.result_file_id } },
  });
  if (!meta.data) throw new UploadError("file_not_found");
  return meta.data;
}
