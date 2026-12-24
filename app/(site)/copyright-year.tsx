import { cacheLife } from "next/cache";
import { yearInColombo } from "./year";

/** The year for the copyright line. Worked out again within the hour, so it turns by itself. */
export async function CopyrightYear() {
  "use cache";
  cacheLife("hours");
  return <>{yearInColombo(new Date())}</>;
}
