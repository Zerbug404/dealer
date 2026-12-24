import { Archivo } from "next/font/google";

/** Headlines on the public website and the sign-in screens. The app itself uses Geist only. */
export const displayFont = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  axes: ["wdth"],
});
