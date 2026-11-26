import { useState } from 'react';
import { Scissors } from 'lucide-react';

interface SalonImageProps {
  src: string;
  alt: string;
  fallbackTitle: string;
  className?: string;
}

export function SalonImage({ src, alt, fallbackTitle, className = '' }: SalonImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F3EDE4] text-[#5B3765] border border-[#E6DDD0] p-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <Scissors className="w-5 h-5 mb-1.5 text-[#5B3765]" strokeWidth={1.5} />
        <span className="font-editorial text-sm font-semibold text-[#241B29]">{fallbackTitle}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
