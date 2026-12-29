import { useEffect, useState } from "react";
import { DEFAULT_CENTER_GEOJSON, toGeoJson } from "../utils/geo.js";

export function useGeolocation() {
  const [location, setLocation] = useState(DEFAULT_CENTER_GEOJSON);
  const [sourceNote, setSourceNote] = useState("Using Bengaluru demo location");
  const [locating, setLocating] = useState(true);

  useEffect(() => {
    if (!navigator.geolocation) {
      setSourceNote("Geolocation unavailable — using Bengaluru demo location");
      setLocating(false);
      return;
    }

    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (cancelled) return;
        setLocation(toGeoJson(pos.coords.latitude, pos.coords.longitude));
        setSourceNote("Live device GPS acquired");
        setLocating(false);
      },
      () => {
        if (cancelled) return;
        setLocation(DEFAULT_CENTER_GEOJSON);
        setSourceNote("GPS denied — using Bengaluru demo location (drag pin to adjust)");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 4000 }
    );

    return () => {
      cancelled = true;
    };
  }, []);

  return { location, setLocation, sourceNote, locating };
}
