import type { Builder } from "./builder";
import type { StreetSoundOptions } from "../sound";

export const skies = ["Daylight", "Overcast", "Sunrise", "Sunset", "Night"] as const;
export type Sky = (typeof skies)[number];

export interface District {
  id: string;
  label: string;
  description: string;
  seed: number;
  sky: Sky;
  waterfront?: boolean;
  sound: StreetSoundOptions;
  load: () => Promise<(builder: Builder) => void>;
}

// Sites are original composites. Their stable seed keeps shared views reproducible.
export const districts: District[] = [
  {
    id: "shinjuku",
    label: "Tokyo · West plaza",
    description: "Cross a landscaped pedestrian deck between office towers and a retail podium in contemporary west Tokyo.",
    seed: 1974,
    sky: "Sunset",
    sound: { facadeDistance: 9, footing: "stone", traffic: 0.55, hum: [[8, 4]] },
    load: async () => (await import("./plaza")).plaza,
  },
  {
    id: "kyoto",
    label: "Kyoto · Merchant lane",
    description: "Follow timber lattice fronts and tiled eaves along a Kyoto merchant lane in 2018.",
    seed: 381,
    sky: "Sunset",
    sound: { facadeDistance: 3.6, footing: "stone", traffic: 0.28 },
    load: async () => (await import("./japan")).machiya,
  },
  {
    id: "shirakawa",
    label: "Shirakawa · Village",
    description: "Walk between steep thatched roofs in an early-summer mountain settlement.",
    seed: 391,
    sky: "Sunrise",
    sound: { facadeDistance: 7, footing: "earth", traffic: 0.015 },
    load: async () => (await import("./rural")).rural,
  },
  {
    id: "kawasaki",
    label: "Kawasaki · Industrial coast",
    description: "Explore the pipework and service roads of the Keihin industrial belt.",
    seed: 831,
    sky: "Night",
    sound: {
      facadeDistance: 8,
      footing: "asphalt",
      traffic: 0.65,
      hum: [
        [-5, -5],
        [6, -24],
      ],
    },
    load: async () => (await import("./industrial")).industrial,
  },
  {
    id: "moscow",
    label: "Moscow · 1964",
    description: "Cross a communal courtyard inspired by the first planned housing blocks of Novye Cheryomushki.",
    seed: 1964,
    sky: "Daylight",
    sound: { facadeDistance: 16, footing: "asphalt", traffic: 0.23 },
    load: async () => (await import("./east")).soviet,
  },
  {
    id: "lviv",
    label: "Lviv · 2012",
    description: "Follow a market street between the masonry townhouses of the old quarter.",
    seed: 2012,
    sky: "Sunset",
    sound: { facadeDistance: 6, footing: "stone", traffic: 0.12 },
    load: async () => (await import("./east")).historic,
  },
  {
    id: "amsterdam",
    label: "Amsterdam · Canal ring",
    description: "Walk the quay between narrow brick houses and the canal.",
    seed: 714,
    sky: "Daylight",
    waterfront: true,
    sound: { facadeDistance: 5, footing: "stone", traffic: 0.22 },
    load: async () => (await import("./west")).canal,
  },
  {
    id: "bergen",
    label: "Bergen · Timber wharf",
    description: "Trace the harbour edge beside the painted timber warehouses of a Bryggen-inspired wharf.",
    seed: 877,
    sky: "Overcast",
    waterfront: true,
    sound: { facadeDistance: 5, footing: "stone", traffic: 0.13 },
    load: async () => (await import("./west")).nordic,
  },
  {
    id: "kowloon",
    label: "Hong Kong · 2006",
    description: "Look up through projecting signs and stacked shopfronts on a Mong Kok side street.",
    seed: 2006,
    sky: "Sunset",
    sound: {
      facadeDistance: 6,
      footing: "asphalt",
      traffic: 1.3,
      hum: [
        [-4, -12],
        [4, 6],
      ],
    },
    load: async () => (await import("./pacific")).asia,
  },
  {
    id: "chicago",
    label: "Chicago · Bungalow belt",
    description: "Walk past brick bungalows, raised porches and front gardens in present-day Chicago.",
    seed: 1926,
    sky: "Daylight",
    sound: { facadeDistance: 12, footing: "asphalt", traffic: 0.58, mains: 60 },
    load: async () => (await import("./pacific")).america,
  },
];
