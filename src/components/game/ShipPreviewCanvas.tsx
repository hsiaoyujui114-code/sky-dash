import React, { useEffect, useRef } from 'react';
import { ShipConfig } from './types';

interface Props {
  ship: ShipConfig;
  size: number;
}

export const ShipPreviewCanvas: React.FC<Props> = ({ ship, size }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  useEffect(() => {
    if (canvasRef.current) {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, size, size);
        ctx.save();
        ctx.translate(size / 2, size / 2);
        // Draw the ship bigger so its details show in the preview
        const scale = Math.min((size - 14) / ship.width, (size - 14) / ship.height, 1.7);
        ctx.scale(scale, scale);
        ctx.shadowColor = ship.baseColor;
        ctx.shadowBlur = 8;
        ship.draw(ctx, ship.width, ship.height, ship.baseColor, false, false);
        ctx.restore();
      }
    }
  }, [ship, size, dpr]);

  return (
    <canvas
      ref={canvasRef}
      width={size * dpr}
      height={size * dpr}
      style={{ width: size, height: size }}
      className="rounded-lg"
    />
  );
};
