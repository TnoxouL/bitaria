import { useState } from "react";
import { CloudUpload } from "lucide-react";
import { bitariaApi } from "../api";

interface CloudUploadButtonProps {
  onUploaded: () => void;
  onNotice: (msg: string) => void;
}

export function CloudUploadButton({ onUploaded, onNotice }: CloudUploadButtonProps) {
  const [uploading, setUploading] = useState(false);

  async function handleUpload() {
    try {
      const picked = await bitariaApi.pickLocalAudioFile();
      if (!picked || picked.trim() === "") return;
      setUploading(true);
      onNotice("正在上传音频到音乐云盘...");
      const res = await bitariaApi.cloudUpload(picked.trim());
      onNotice(
        res.instant_match
          ? `云盘秒传成功：《${res.title}》`
          : `已上传至音乐云盘：《${res.title}》`,
      );
      onUploaded();
    } catch (err: unknown) {
      onNotice(`云盘上传失败: ${String(err)}`);
    } finally {
      setUploading(false);
    }
  }

  return (
    <button
      type="button"
      disabled={uploading}
      onClick={() => void handleUpload()}
      className={
        "ba-btn flex items-center gap-1.5 rounded-full bg-sky-600 px-4 py-1.5 " +
        "text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-45"
      }
    >
      <CloudUpload className="h-3.5 w-3.5" />
      <span>{uploading ? "上传中..." : "上传音乐到云盘"}</span>
    </button>
  );
}
