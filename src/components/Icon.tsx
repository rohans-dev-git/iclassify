import React from 'react';

const svgInnerCache = new Map<string, string>();

function extractSvgInner(dataUri: string): string {
  const cached = svgInnerCache.get(dataUri);
  if (cached !== undefined) return cached;

  const openIdx = dataUri.indexOf('<svg');
  const startTagEnd = openIdx >= 0 ? dataUri.indexOf('>', openIdx) : -1;
  const closeIdx = dataUri.lastIndexOf('</svg>');
  const inner =
    startTagEnd >= 0 && closeIdx > startTagEnd
      ? dataUri.slice(startTagEnd + 1, closeIdx)
      : '';
  svgInnerCache.set(dataUri, inner);
  return inner;
}

interface IconProps {
  icon: string;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
}

export const Icon: React.FC<IconProps> = ({ icon, className, style, title }) => {
  const inner = extractSvgInner(icon);
  return (
    <svg
      viewBox="0 0 512 512"
      className={className ? `ic-svg-icon ${className}` : 'ic-svg-icon'}
      style={style}
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={title ? { __html: `<title>${title}</title>${inner}` } : { __html: inner }}
    />
  );
};
