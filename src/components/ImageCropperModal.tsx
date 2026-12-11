import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Crop, RotateCcw, RotateCw, ZoomIn, ZoomOut, Check, X, Move } from 'lucide-react';

export type CropAspectId = '16:9' | '21:9' | '4:3' | '1:1' | 'free';

interface AspectOption {
  id: CropAspectId;
  label: string;
  ratio: number | null;
}

const ASPECT_OPTIONS: AspectOption[] = [
  { id: '16:9', label: '16:9 Banner', ratio: 16 / 9 },
  { id: '21:9', label: '21:9 Wide', ratio: 21 / 9 },
  { id: '4:3', label: '4:3 Classic', ratio: 4 / 3 },
  { id: '1:1', label: '1:1 Square', ratio: 1 },
  { id: 'free', label: 'Original', ratio: null },
];

interface ImageCropperModalProps {
  isOpen: boolean;
  imageSrc: string;
  title?: string;
  defaultAspect?: CropAspectId;
  maxOutputWidth?: number;
  onCancel: () => void;
  onApply: (croppedDataUrl: string) => void;
  onError?: (message: string) => void;
}

export const ImageCropperModal: React.FC<ImageCropperModalProps> = ({
  isOpen,
  imageSrc,
  title = 'Crop & Adjust Image',
  defaultAspect = '16:9',
  maxOutputWidth = 1400,
  onCancel,
  onApply,
  onError,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [aspectId, setAspectId] = useState<CropAspectId>(defaultAspect);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0); // degrees: 0, 90, 180, 270
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [applying, setApplying] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);

  useEffect(() => {
    if (!isOpen || !imageSrc) return;
    setAspectId(defaultAspect);
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
    setLoadFailed(false);
    setLoadedImg(null);

    const img = new Image();
    if (!imageSrc.startsWith('data:') && !imageSrc.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      setLoadedImg(img);
      setLoadFailed(false);
    };
    img.onerror = () => {
      setLoadFailed(true);
      onError?.('Unable to load this remote image for cropping due to cross-origin restrictions. Upload an image file from your device instead.');
    };
    img.src = imageSrc;
  }, [isOpen, imageSrc, defaultAspect, onError]);

  const getActiveRatio = useCallback((): number => {
    const selected = ASPECT_OPTIONS.find((opt) => opt.id === aspectId);
    if (selected?.ratio) return selected.ratio;
    if (loadedImg) {
      const isRotatedOdd = Math.abs(rotation) % 180 === 90;
      const w = isRotatedOdd ? loadedImg.naturalHeight : loadedImg.naturalWidth;
      const h = isRotatedOdd ? loadedImg.naturalWidth : loadedImg.naturalHeight;
      if (w > 0 && h > 0) return w / h;
    }
    return 16 / 9;
  }, [aspectId, loadedImg, rotation]);

  const activeRatio = getActiveRatio();

  // Compute rendered dimensions inside the modal preview stage
  const stageWidth = 520;
  const stageHeight = Math.min(360, Math.max(190, Math.round(stageWidth / activeRatio)));
  const previewFrameWidth = Math.round(stageHeight * activeRatio);
  const previewFrameHeight = stageHeight;

  const isRotatedOdd = Math.abs(rotation) % 180 === 90;
  const imgNaturalW = loadedImg ? (isRotatedOdd ? loadedImg.naturalHeight : loadedImg.naturalWidth) : 1600;
  const imgNaturalH = loadedImg ? (isRotatedOdd ? loadedImg.naturalWidth : loadedImg.naturalHeight) : 900;

  // Base scale fills the crop frame cleanly ("cover") at zoom=1
  const baseScale = Math.max(previewFrameWidth / imgNaturalW, previewFrameHeight / imgNaturalH);
  const effectiveScale = baseScale * zoom;
  const displayedW = imgNaturalW * effectiveScale;
  const displayedH = imgNaturalH * effectiveScale;

  const clampOffset = useCallback(
    (nx: number, ny: number) => {
      const maxX = Math.max(0, (displayedW - previewFrameWidth) / 2);
      const maxY = Math.max(0, (displayedH - previewFrameHeight) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, nx)),
        y: Math.max(-maxY, Math.min(maxY, ny)),
      };
    },
    [displayedW, displayedH, previewFrameWidth, previewFrameHeight]
  );

  useEffect(() => {
    setOffset((prev) => clampOffset(prev.x, prev.y));
  }, [zoom, aspectId, rotation, clampOffset]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loadedImg) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setOffset(clampOffset(dragStartRef.current.origX + dx, dragStartRef.current.origY + dy));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    dragStartRef.current = null;
  };

  const handleReset = () => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  };

  const handleApplyCrop = () => {
    if (!loadedImg || loadFailed) return;
    setApplying(true);
    try {
      let targetWidth = Math.min(
        maxOutputWidth,
        Math.max(480, Math.round(previewFrameWidth / effectiveScale))
      );
      let targetHeight = Math.max(120, Math.round(targetWidth / activeRatio));
      const maxChars = 420000;
      const qualities = [0.85, 0.72, 0.6, 0.48];
      let finalDataUrl = '';

      for (let pass = 0; pass < 3; pass++) {
        const outCanvas = document.createElement('canvas');
        outCanvas.width = targetWidth;
        outCanvas.height = targetHeight;
        const ctx = outCanvas.getContext('2d');
        if (!ctx) {
          throw new Error('Canvas context unavailable');
        }

        ctx.fillStyle = '#0A140F';
        ctx.fillRect(0, 0, targetWidth, targetHeight);

        const outputScaleRatio = targetWidth / previewFrameWidth;
        ctx.save();
        ctx.translate(
          targetWidth / 2 + offset.x * outputScaleRatio,
          targetHeight / 2 + offset.y * outputScaleRatio
        );
        ctx.rotate((rotation * Math.PI) / 180);
        ctx.scale(effectiveScale * outputScaleRatio, effectiveScale * outputScaleRatio);
        ctx.drawImage(
          loadedImg,
          -loadedImg.naturalWidth / 2,
          -loadedImg.naturalHeight / 2,
          loadedImg.naturalWidth,
          loadedImg.naturalHeight
        );
        ctx.restore();

        for (const q of qualities) {
          const candidate = outCanvas.toDataURL('image/jpeg', q);
          finalDataUrl = candidate;
          if (candidate.length <= maxChars) {
            onApply(candidate);
            return;
          }
        }

        targetWidth = Math.max(420, Math.round(targetWidth * 0.78));
        targetHeight = Math.max(120, Math.round(targetWidth / activeRatio));
      }

      onApply(finalDataUrl);
    } catch {
      onError?.('Could not export cropped image due to browser security restrictions on this remote URL. Please upload a local photo file instead.');
    } finally {
      setApplying(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[90] bg-[#0A140F]/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-[#0F1B15] border border-white/15 rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden text-[#E8E8E8]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#C0FD02]/15 border border-[#C0FD02]/35 text-[#C0FD02] flex items-center justify-center">
              <Crop className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-white leading-tight">
                {title}
              </h3>
              <p className="text-[11px] text-[#E8E8E8]/60">
                Drag to reposition • Use zoom &amp; aspect controls to frame cleanly
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/15 text-[#E8E8E8]/80 flex items-center justify-center transition cursor-pointer"
            aria-label="Close cropper"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Aspect Ratio Bar */}
        <div className="px-5 pt-4 pb-2 flex flex-wrap items-center gap-1.5">
          {ASPECT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setAspectId(opt.id)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer border ${
                aspectId === opt.id
                  ? 'bg-[#C0FD02] text-[#0A140F] border-[#C0FD02]'
                  : 'bg-[#16231C] text-[#E8E8E8]/75 border-white/10 hover:border-white/25'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Crop Viewport */}
        <div className="px-5 py-3 flex items-center justify-center">
          {loadFailed ? (
            <div className="w-full py-12 px-6 bg-[#16231C] border border-red-400/30 rounded-2xl text-center space-y-2">
              <p className="text-xs font-bold text-red-300">Remote image cannot be cropped directly</p>
              <p className="text-[11px] text-[#E8E8E8]/65">
                This URL does not allow cross-origin editing. Upload a local image from your gallery or device to crop freely.
              </p>
            </div>
          ) : !loadedImg ? (
            <div className="w-full h-56 bg-[#16231C] rounded-2xl flex flex-col items-center justify-center gap-2.5 border border-white/10">
              <div className="w-6 h-6 border-2 border-[#C0FD02]/30 border-t-[#C0FD02] rounded-full animate-spin" />
              <span className="text-xs text-[#E8E8E8]/65 font-medium">Preparing image...</span>
            </div>
          ) : (
            <div className="w-full flex flex-col items-center">
              <div
                ref={stageRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                style={{
                  width: '100%',
                  maxWidth: `${previewFrameWidth}px`,
                  aspectRatio: String(activeRatio),
                }}
                className="relative overflow-hidden rounded-2xl bg-[#0A140F] border-2 border-[#C0FD02] shadow-[0_0_24px_rgba(192,253,2,0.12)] select-none touch-none cursor-grab active:cursor-grabbing"
              >
                <div
                  className="absolute inset-0 flex items-center justify-center pointer-events-none"
                  style={{
                    transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
                  }}
                >
                  <img
                    src={imageSrc}
                    alt="Crop preview"
                    draggable={false}
                    style={{
                      width: `${Math.round(loadedImg.naturalWidth * effectiveScale)}px`,
                      height: `${Math.round(loadedImg.naturalHeight * effectiveScale)}px`,
                      maxWidth: 'none',
                      maxHeight: 'none',
                      transform: `rotate(${rotation}deg)`,
                      transformOrigin: 'center center',
                    }}
                  />
                </div>

                {/* Rule of thirds guide overlay */}
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-30">
                  <div className="border-r border-b border-white/40" />
                  <div className="border-r border-b border-white/40" />
                  <div className="border-b border-white/40" />
                  <div className="border-r border-b border-white/40" />
                  <div className="border-r border-b border-white/40" />
                  <div className="border-b border-white/40" />
                  <div className="border-r border-white/40" />
                  <div className="border-r border-white/40" />
                  <div />
                </div>

                <div className="pointer-events-none absolute bottom-2 right-2 px-2.5 py-1 rounded-lg bg-[#0A140F]/75 backdrop-blur-xs text-[10px] font-bold text-[#E8E8E8]/85 flex items-center gap-1 border border-white/10">
                  <Move className="w-3 h-3 text-[#C0FD02]" />
                  Drag to pan
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Zoom & Rotate Controls */}
        <div className="px-5 pb-4 pt-1 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-1">
            <ZoomOut className="w-4 h-4 text-[#E8E8E8]/60 shrink-0" />
            <input
              type="range"
              min="1"
              max="3"
              step="0.02"
              value={zoom}
              disabled={!loadedImg}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              aria-label="Zoom image"
              className="flex-1 accent-[#C0FD02] cursor-pointer"
            />
            <ZoomIn className="w-4 h-4 text-[#E8E8E8]/60 shrink-0" />
            <span className="text-[11px] font-mono font-bold text-[#C0FD02] w-11 text-right">
              {zoom.toFixed(1)}x
            </span>
          </div>

          <div className="flex items-center gap-1.5 justify-end">
            <button
              type="button"
              disabled={!loadedImg}
              onClick={() => setRotation((r) => (r - 90 + 360) % 360)}
              className="px-2.5 py-1.5 rounded-xl bg-[#16231C] hover:bg-white/10 border border-white/10 text-xs font-bold text-[#E8E8E8] disabled:opacity-40 transition flex items-center gap-1 cursor-pointer"
              title="Rotate left 90°"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#C0FD02]" />
              <span>-90°</span>
            </button>
            <button
              type="button"
              disabled={!loadedImg}
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="px-2.5 py-1.5 rounded-xl bg-[#16231C] hover:bg-white/10 border border-white/10 text-xs font-bold text-[#E8E8E8] disabled:opacity-40 transition flex items-center gap-1 cursor-pointer"
              title="Rotate right 90°"
            >
              <RotateCw className="w-3.5 h-3.5 text-[#C0FD02]" />
              <span>+90°</span>
            </button>
            <button
              type="button"
              disabled={!loadedImg}
              onClick={handleReset}
              className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-[#E8E8E8]/80 disabled:opacity-40 transition cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 bg-[#0A140F]/60 border-t border-white/10 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#E8E8E8]/80 transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!loadedImg || loadFailed || applying}
            onClick={handleApplyCrop}
            className="px-5 py-2 rounded-xl bg-[#C0FD02] hover:brightness-95 text-[#0A140F] text-xs font-extrabold transition flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{applying ? 'Applying Crop...' : 'Apply Cropped Image'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
