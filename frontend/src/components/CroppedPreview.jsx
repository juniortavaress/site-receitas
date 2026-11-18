import { useState } from 'react';

/** Shows the part of a photo chosen by `crop` ({x, y, w}), in the 4:3 shape the cards use. */
export default function CroppedPreview({ src, crop, alt }) {
  const [ratio, setRatio] = useState(null); // photo height / width, known once it has loaded
  const style = ratio && crop
    ? {
        width: `${100 / crop.w}%`,
        left: `${(-crop.x / crop.w) * 100}%`,
        top: `${(-crop.y * ratio) / (0.75 * crop.w) * 100}%`,
      }
    : { visibility: 'hidden' };
  return (
    <div className="cropped-preview">
      <img src={src} alt={alt} style={style} draggable={false}
        onLoad={(e) => setRatio(e.currentTarget.naturalHeight / e.currentTarget.naturalWidth)} />
    </div>
  );
}
