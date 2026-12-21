import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../api";
import {
  clearFileDownloadsForTest,
  getFileDownloadsSnapshot,
  startWorkspaceFileDownload,
} from "./fileDownloads";

vi.mock("../api", () => ({
  downloadSessionWorkspaceFile: vi.fn(),
  readSessionWorkspaceFileForDownload: vi.fn(),
}));

vi.mock("../backend", () => ({
  isLocalBackend: vi.fn(() => false),
}));

describe("workspace file downloads on Android", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    clearFileDownloadsForTest();
    delete window.HelixAndroid;
  });

  afterEach(() => {
    clearFileDownloadsForTest();
    delete window.HelixAndroid;
    vi.useRealTimers();
  });

  it("saves remote workspace files through the native MediaStore bridge", async () => {
    vi.mocked(api.readSessionWorkspaceFileForDownload).mockResolvedValue({
      name: "report.pdf",
      mimeType: "application/pdf",
      base64Data: "AQID",
      sizeBytes: 3,
    });
    const saveBase64File = vi.fn(() =>
      JSON.stringify({
        ok: true,
        uri: "content://media/external/downloads/7",
        name: "report.pdf",
        size: 3,
      }),
    );
    window.HelixAndroid = { saveBase64File };

    await startWorkspaceFileDownload("session-1", "/workspace/out/report.pdf");

    expect(saveBase64File).toHaveBeenCalledWith(
      "report.pdf",
      "application/pdf",
      "AQID",
    );
    const downloads = getFileDownloadsSnapshot();
    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toMatchObject({
      fileName: "report.pdf",
      status: "completed",
      progress: 100,
      sizeBytes: 3,
      savedPath: "content://media/external/downloads/7",
    });
  });

  it("surfaces native save failures as download errors", async () => {
    vi.mocked(api.readSessionWorkspaceFileForDownload).mockResolvedValue({
      name: "report.pdf",
      mimeType: "application/pdf",
      base64Data: "AQID",
      sizeBytes: 3,
    });
    window.HelixAndroid = {
      saveBase64File: vi.fn(() =>
        JSON.stringify({ ok: false, error: "Disk full" }),
      ),
    };

    await startWorkspaceFileDownload("session-1", "/workspace/out/report.pdf");

    const downloads = getFileDownloadsSnapshot();
    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toMatchObject({
      status: "error",
      progress: 100,
      error: "Disk full",
    });
  });
});
