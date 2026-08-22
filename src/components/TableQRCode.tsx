"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";

interface Props {
  tableId: string;
  label: string;
}

export default function TableQRCode({ tableId, label }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  useEffect(() => {
    const orderUrl = `${window.location.origin}/order/${tableId}`;
    if (canvasRef.current) {
      QRCode.toCanvas(canvasRef.current, orderUrl, { width: 160, margin: 1 });
    }
    QRCode.toDataURL(orderUrl, { width: 1024, margin: 2 }).then(setDownloadUrl);
  }, [tableId]);

  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-zinc-200 bg-white p-4">
      <canvas ref={canvasRef} />
      <p className="text-sm font-medium text-zinc-900">{label}</p>
      {downloadUrl && (
        <a
          href={downloadUrl}
          download={`qr-${label.toLowerCase().replace(/\s+/g, "-")}.png`}
          className="text-xs font-medium text-zinc-600 underline hover:text-zinc-900"
        >
          Descargar QR
        </a>
      )}
    </div>
  );
}
