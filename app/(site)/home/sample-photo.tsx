import Image, { type StaticImageData } from "next/image";
import type { Photo } from "../content";
import backpacks from "./photos/backpacks.webp";
import biscuits from "./photos/biscuits.webp";
import bubblewrap from "./photos/bubblewrap.webp";
import bulbs from "./photos/bulbs.webp";
import caps from "./photos/caps.webp";
import carrots from "./photos/carrots.webp";
import cartons from "./photos/cartons.webp";
import chargers from "./photos/chargers.webp";
import envelopes from "./photos/envelopes.webp";
import handles from "./photos/handles.webp";
import headphones from "./photos/headphones.webp";
import ladders from "./photos/ladders.webp";
import mangoes from "./photos/mangoes.webp";
import microwaves from "./photos/microwaves.webp";
import onions from "./photos/onions.webp";
import shirts from "./photos/shirts.webp";
import shoes from "./photos/shoes.webp";
import speakers from "./photos/speakers.webp";
import stretchwrap from "./photos/stretchwrap.webp";
import taps from "./photos/taps.webp";
import wireless from "./photos/wireless.webp";
import styles from "./sample-photo.module.css";

const photos: Record<Photo, StaticImageData> = {
  backpacks,
  biscuits,
  bubblewrap,
  bulbs,
  caps,
  carrots,
  cartons,
  chargers,
  envelopes,
  handles,
  headphones,
  ladders,
  mangoes,
  microwaves,
  onions,
  shirts,
  shoes,
  speakers,
  stretchwrap,
  taps,
  wireless,
};

/**
 * A photo of sample goods, always beside its name, so it is silent for screen readers.
 * The files are already small: they skip the resizing service and its monthly limit.
 */
export function SamplePhoto({ photo }: { photo: Photo }) {
  return <Image src={photos[photo]} alt="" unoptimized className={styles.photo} />;
}
