import { useEffect, useMemo } from "react";
import L from "leaflet";
import { Circle, MapContainer, Marker, Polyline, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { DEFAULT_CENTER_GEOJSON, toGeoJson, toLeaflet } from "../utils/geo.js";

function createBadgeIcon(label, bgColor, extraClass = "") {
  return L.divIcon({
    className: "",
    html: `<div class="${extraClass}" style="width:30px;height:30px;border-radius:9999px;background:${bgColor};color:#fff;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.3);">${label}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

function RecenterHelper({ center }) {
  const map = useMap();
  useEffect(() => {
    if (center) {
      map.panTo(toLeaflet(center), { animate: true });
    }
  }, [center?.[0], center?.[1], map]);
  return null;
}

function ClickToMovePin({ onPick }) {
  useMapEvents({
    click(e) {
      if (onPick) {
        onPick(toGeoJson(e.latlng.lat, e.latlng.lng));
      }
    },
  });
  return null;
}

export default function MapView({
  center = DEFAULT_CENTER_GEOJSON,
  zoom = 13,
  incidents = [],
  ambulances = [],
  hospitals = [],
  routeToScene = [],
  routeToHospital = [],
  corridorCircle = null,
  draggablePin = null,
  heightClass = "h-[420px]",
  autoPan = false,
}) {
  const icons = useMemo(
    () => ({
      incidentActive: createBadgeIcon("!", "#dc2626", "kira-incident-pulse"),
      incidentOther: createBadgeIcon("!", "#d97706"),
      ambulance: createBadgeIcon("A", "#059669"),
      hospital: createBadgeIcon("H", "#2563eb"),
      pin: createBadgeIcon("P", "#4f46e5"),
    }),
    []
  );

  const sceneLatLngs = useMemo(() => routeToScene.map((p) => toLeaflet(p)), [routeToScene]);
  const hospitalLatLngs = useMemo(
    () => routeToHospital.map((p) => toLeaflet(p)),
    [routeToHospital]
  );

  return (
    <div className={`w-full overflow-hidden rounded-xl border border-slate-200 shadow-sm ${heightClass}`}>
      <MapContainer
        center={toLeaflet(center)}
        zoom={zoom}
        className="h-full w-full"
        scrollWheelZoom
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {autoPan && <RecenterHelper center={center} />}
        {draggablePin?.onDragEnd && <ClickToMovePin onPick={draggablePin.onDragEnd} />}

        {corridorCircle?.center && (
          <Circle
            center={toLeaflet(corridorCircle.center)}
            radius={corridorCircle.radiusMeters || 600}
            pathOptions={{
              color: "#dc2626",
              fillColor: "#ef4444",
              fillOpacity: 0.14,
              weight: 2,
              dashArray: "6 6",
            }}
          />
        )}

        {sceneLatLngs.length >= 2 && (
          <Polyline
            positions={sceneLatLngs}
            pathOptions={{ color: "#d97706", weight: 4, dashArray: "8 6" }}
          />
        )}

        {hospitalLatLngs.length >= 2 && (
          <Polyline
            positions={hospitalLatLngs}
            pathOptions={{ color: "#059669", weight: 5 }}
          />
        )}

        {hospitals.map((h) => (
          <Marker
            key={h._id || h.name}
            position={toLeaflet(h.location.coordinates)}
            icon={icons.hospital}
          >
            <Popup>
              <div className="text-xs">
                <div className="font-bold">{h.name}</div>
                <div className="text-slate-600">{h.address}</div>
                <div className="mt-1 font-medium text-blue-700">
                  Beds available: {h.availableBeds ?? "—"}
                </div>
              </div>
            </Popup>
          </Marker>
        ))}

        {ambulances.map((a) => (
          <Marker
            key={a._id || a.code}
            position={toLeaflet(a.location.coordinates)}
            icon={icons.ambulance}
          >
            <Popup>
              <div className="text-xs">
                <div className="font-bold">{a.code}</div>
                <div className="text-slate-600">Status: {a.status}</div>
              </div>
            </Popup>
          </Marker>
        ))}

        {incidents.map((inc) => (
          <Marker
            key={inc._id}
            position={toLeaflet(inc.location.coordinates)}
            icon={inc.status === "ACTIVE" ? icons.incidentActive : icons.incidentOther}
          >
            <Popup>
              <div className="text-xs">
                <div className="font-bold text-red-700">{inc.status.replaceAll("_", " ")}</div>
                <div>Severity: {inc.severity}</div>
                {inc.notes && <div className="mt-1 text-slate-600">{inc.notes}</div>}
              </div>
            </Popup>
          </Marker>
        ))}

        {draggablePin?.position && (
          <Marker
            position={toLeaflet(draggablePin.position)}
            icon={icons.pin}
            draggable
            eventHandlers={{
              dragend(e) {
                const pos = e.target.getLatLng();
                draggablePin.onDragEnd?.(toGeoJson(pos.lat, pos.lng));
              },
            }}
          >
            <Popup>{draggablePin.label || "Drag pin or click map to move"}</Popup>
          </Marker>
        )}
      </MapContainer>
    </div>
  );
}
