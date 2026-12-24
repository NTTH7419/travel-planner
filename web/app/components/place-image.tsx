// A place's photo with its credit, or a drawing for its category. The API
// sends only photos that may be shown in public, each with author and licence.

import { useState } from "react";
import {
  commonsFilePage,
  commonsLicenseUrl,
} from "../../../src/places/commons-photo";
import type { Photo } from "../api";

const SYMBOLS: Record<string, string> = {
  art_culture: "🎭",
  cafe: "☕",
  entertainment: "🎡",
  landmark: "🏛️",
  market: "🧺",
  museum: "🖼️",
  nightlife: "🍸",
  park_nature: "🌳",
  religious_site: "⛩️",
  restaurant: "🍽️",
  shopping_mall: "🛍️",
  street_food: "🍜",
};

export function PlaceImage({
  photo,
  category,
  label,
  alt,
}: {
  photo: Photo | null;
  category: string;
  label: string;
  alt: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  if (photo && photo.url !== failedUrl) {
    const source = commonsFilePage(photo.url);
    const license = commonsLicenseUrl(photo.license);
    return (
      <figure className="place-image">
        <img
          src={photo.url}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(photo.url)}
        />
        <figcaption>
          Photo: {photo.attribution}
          {source && (
            <>
              {" "}
              · <a href={source}>Wikimedia Commons</a>
            </>
          )}
          {" · "}
          {license ? <a href={license}>{photo.license}</a> : photo.license}
        </figcaption>
      </figure>
    );
  }
  return (
    <figure className={`place-image placeholder cat-${category}`}>
      <span aria-hidden="true">{SYMBOLS[category] ?? "📍"}</span>
      <figcaption>Illustration: {label}</figcaption>
    </figure>
  );
}
