import { useEffect, useRef } from 'react';

interface WaveformVisualizerProps {
  isRecording: boolean;
  audioLevel?: number;
  className?: string;
}

export default function WaveformVisualizer({
  isRecording,
  audioLevel = 0,
  className
}: WaveformVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      if (!canvas) return;

      const width = canvas.width;
      const height = canvas.height;

      ctx.clearRect(0, 0, width, height);

      if (isRecording) {
        // Animated waveform based on actual audio level
        const bars = 50;
        const barWidth = width / bars;

        for (let i = 0; i < bars; i++) {
          // Create a wave effect with the audio level as the base amplitude
          const wave = Math.sin(Date.now() / 200 + i * 0.3) * 0.5 + 0.5;
          const noise = Math.random() * 0.3;
          const barHeight = Math.min(
            height * 0.95,
            (audioLevel * height * 2 * (0.3 + wave * 0.5 + noise))
          );

          const x = i * barWidth;
          const y = (height - barHeight) / 2;

          const gradient = ctx.createLinearGradient(0, y, 0, y + barHeight);
          gradient.addColorStop(0, '#3B82F6');
          gradient.addColorStop(0.5, '#60A5FA');
          gradient.addColorStop(1, '#93C5FD');

          ctx.fillStyle = gradient;

          // Draw rounded bar
          const radius = Math.min(barWidth - 2, 8) / 2;
          ctx.beginPath();
          ctx.roundRect(x + 1, y, barWidth - 2, barHeight, radius);
          ctx.fill();
        }

        animationRef.current = requestAnimationFrame(draw);
      } else if (audioLevel > 0) {
        // Static waveform based on last audio level
        const bars = 50;
        const barWidth = width / bars;

        for (let i = 0; i < bars; i++) {
          const wave = Math.sin(i * 0.3) * 0.5 + 0.5;
          const barHeight = Math.min(
            height * 0.8,
            (audioLevel * height * 1.5 * (0.3 + wave * 0.5))
          );

          const x = i * barWidth;
          const y = (height - barHeight) / 2;

          const gradient = ctx.createLinearGradient(0, y, 0, y + barHeight);
          gradient.addColorStop(0, '#3B82F6');
          gradient.addColorStop(1, '#60A5FA');

          ctx.fillStyle = gradient;

          const radius = Math.min(barWidth - 1, 6) / 2;
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth - 1, barHeight, radius);
          ctx.fill();
        }
      } else {
        // Placeholder waveform
        ctx.fillStyle = '#E5E7EB';
        const centerY = height / 2;
        ctx.fillRect(0, centerY - 1, width, 2);

        // Add some subtle wave patterns
        ctx.strokeStyle = '#F3F4F6';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const y = centerY + Math.sin(i * 1.5) * 20;
          ctx.moveTo(0, y);
          ctx.bezierCurveTo(
            width * 0.25, y + Math.sin(i) * 10,
            width * 0.75, y - Math.sin(i) * 10,
            width, y
          );
        }
        ctx.stroke();
      }
    };

    draw();

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [isRecording, audioLevel]);

  return (
    <canvas
      ref={canvasRef}
      width={800}
      height={200}
      className={className}
    />
  );
}
