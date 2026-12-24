import { flushSync } from 'react-dom';
import { CircleAlert, RefreshCw } from 'lucide-react';
import type { LocalityDetection } from '../../../hooks/use-locality-detection';

const formatAccuracy = (metres: number) =>
  metres < 1000 ? `${Math.max(1, Math.round(metres))} m` : `${(metres / 1000).toFixed(1)} km`;

/** What was filled in from the position of this device, with the ways to change it. */
export function LocationCard({
  detection,
  disabled,
}: {
  detection: LocalityDetection;
  disabled: boolean;
}) {
  const { fill, detecting } = detection;
  const undo = () => {
    // Applied at once, because the locality field is replaced to restart its highlight.
    flushSync(detection.undo);
    // The button disappears, so keyboard focus moves to the field that it changed.
    document.getElementById('host-city-location')?.focus();
  };
  return (
    <div role="status">
      {!disabled && fill && !detecting && (
        <div className="mt-4 rounded-[16px] border border-[#DDD4FE] bg-[#FAF8FF] p-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="h-[88px] w-full shrink-0 overflow-hidden rounded-[12px] border border-[#DDD4FE] bg-[#f4f0ff] sm:w-[132px]">
              <svg
                aria-hidden="true"
                viewBox="0 0 320 64"
                preserveAspectRatio="xMidYMid slice"
                className="block h-full w-full"
                fill="none"
              >
                <path d="M0 64V44Q50 8 104 34T204 24T320 36V64Z" fill="#ede9fe" />
                <path
                  d="M0 34Q50 -2 104 24T204 14T320 26M0 54Q50 20 104 45T204 36T320 47"
                  stroke="#c4b5fd"
                />
                <path d="M0 60C70 58 82 40 150 42S238 58 320 20" stroke="#fff" strokeWidth="5" />
                <circle cx="160" cy="42" r="12" fill="#6d4aff" fillOpacity=".16" />
                <circle cx="160" cy="42" r="5" fill="#6d4aff" stroke="#fff" strokeWidth="2" />
              </svg>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[14px] font-bold text-[#261C63]">
                  {detection.localityFilled ? fill.name : 'Address filled from your location'}
                </p>
                <span className="rounded-full border border-[#C4B5FD] bg-white px-2 py-0.5 text-[11px] leading-4 font-semibold tabular-nums text-[#4B28D9]">
                  ~{formatAccuracy(fill.accuracyMetres)} accuracy
                </span>
                {detection.addressFilled && (
                  <span className="text-[11px] text-[#57536A]">Powered by Geoapify</span>
                )}
              </div>
              {detection.addressFilled && (
                <p className="mt-1 max-w-none break-words text-[12.5px] leading-snug text-[#57536A]">
                  {fill.address}
                </p>
              )}
              <p className="mt-1.5 flex max-w-none items-start gap-1.5 text-[11.5px] leading-4 text-[#78480A]">
                <CircleAlert
                  aria-hidden="true"
                  className="mt-px h-3.5 w-3.5 shrink-0 text-[#D97706]"
                />
                <span>
                  Please verify the building landmark — indoor or hillside GPS can drift slightly.
                </span>
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={detection.detect}
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#D4C9FC] bg-white px-2.5 py-1 text-[11.5px] leading-4 font-semibold text-[#261C63] hover:border-[#6D4AFF]"
                >
                  <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                  Re-detect
                </button>
                <button
                  type="button"
                  onClick={undo}
                  className="rounded-[8px] px-2.5 py-1 text-[11.5px] leading-4 font-semibold text-[#57536A] hover:bg-white hover:text-[#171923]"
                >
                  Undo auto-fill
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
