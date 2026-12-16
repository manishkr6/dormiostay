// Amenity icon resolution shared by the listing wizard (T-17) and property details (T-27). The
// catalog's icon value is a free-text hint, so the name and hint select a known icon and every
// unrecognised amenity falls back to a neutral icon.
import {
  Car,
  Droplets,
  Shield,
  Sparkles,
  Utensils,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react';

export function amenityIcon(name: string, iconHint: string | null | undefined): LucideIcon {
  const key = `${name} ${iconHint ?? ''}`.toLowerCase();
  if (key.includes('wifi') || key.includes('internet')) return Wifi;
  if (key.includes('power') || key.includes('backup') || key.includes('electric')) return Zap;
  if (key.includes('cctv') || key.includes('security') || key.includes('guard')) return Shield;
  if (key.includes('meal') || key.includes('food') || key.includes('kitchen')) return Utensils;
  if (key.includes('park')) return Car;
  if (key.includes('water') || key.includes('geyser') || key.includes('hot')) return Droplets;
  return Sparkles;
}
