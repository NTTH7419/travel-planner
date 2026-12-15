// A place's photo with its credit, or a drawing for its category. The API
// sends only photos that may be shown in public, each with author and licence.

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
  if (photo)
    return (
      <figure className="place-image">
        <img src={photo.url} alt={alt} loading="lazy" />
        <figcaption>
          Photo: {photo.attribution}, {photo.license}
        </figcaption>
      </figure>
    );
  return (
    <figure className={`place-image placeholder cat-${category}`}>
      <span aria-hidden="true">{SYMBOLS[category] ?? "📍"}</span>
      <figcaption>Illustration: {label}</figcaption>
    </figure>
  );
}
