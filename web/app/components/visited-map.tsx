import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { VisitedPlace } from "../api";

export function VisitedMap({ places }: { places: readonly VisitedPlace[] }) {
  const container = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (!element || places.length === 0) return;
    let active = true;
    let map: LeafletMap | undefined;

    void import("leaflet")
      .then((leaflet) => {
        if (!active) return;
        const instance = leaflet.map(element, { scrollWheelZoom: false });
        map = instance;
        leaflet
          .tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          })
          .addTo(instance);
        const points = places.map(({ lat, lon, name }) => {
          const position = leaflet.latLng(lat, lon);
          const label = document.createElement("span");
          label.textContent = name;
          leaflet
            .circleMarker(position, { radius: 7 })
            .bindTooltip(label)
            .addTo(instance);
          return position;
        });
        instance.fitBounds(leaflet.latLngBounds(points), {
          padding: [24, 24],
          maxZoom: 15,
        });
      })
      .catch(() => {
        if (!active) return;
        map?.remove();
        map = undefined;
        setUnavailable(true);
      });

    return () => {
      active = false;
      map?.remove();
    };
  }, [places]);

  return unavailable ? (
    <p>The map could not load. Your check-ins are listed below.</p>
  ) : (
    <div
      className="visited-map"
      ref={container}
      role="region"
      aria-label="Map of places you have checked in to"
    />
  );
}
