import { useState, type SyntheticEvent } from 'react';
import { buildSrcset, hasVariants } from '@/utils/image';
import type { Banner } from '@/types';

export const PHONE_MEDIA = '(max-width: 639px)';

type BannerImageProps = {
  banner: Pick<Banner, 'image_url' | 'image_url_mobile' | 'title'>;
  className?: string;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
  onLoad?: (e: SyntheticEvent<HTMLImageElement>) => void;
};

function srcsetFor(url: string, failed: boolean): string {
  return !failed && hasVariants(url) ? buildSrcset(url) : url;
}

export default function BannerImage({
  banner,
  className = 'w-full h-full object-cover object-center',
  loading = 'lazy',
  fetchPriority = 'auto',
  onLoad,
}: BannerImageProps) {
  const [failed, setFailed] = useState(false);
  const desktop = banner.image_url || banner.image_url_mobile;
  const phone = banner.image_url_mobile;
  if (!desktop) return null;

  return (
    <picture>
      {phone && phone !== desktop && (
        <source media={PHONE_MEDIA} srcSet={srcsetFor(phone, failed)} sizes="100vw" />
      )}
      <img
        src={desktop}
        srcSet={!failed && hasVariants(desktop) ? buildSrcset(desktop) : undefined}
        sizes="100vw"
        alt={banner.title || ''}
        className={className}
        loading={loading}
        fetchPriority={fetchPriority}
        decoding="async"
        onLoad={onLoad}
        onError={() => {
          if (!failed) setFailed(true);
        }}
      />
    </picture>
  );
}
