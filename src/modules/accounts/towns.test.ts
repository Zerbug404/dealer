import { describe, expect, it } from "vitest";
import { townsByDistrict } from "./town-list";
import { findTowns, standardTown, towns } from "./towns";

const names = (text: string) => findTowns(text).map((town) => town.name);

/** What people might type, and the town that must come first. */
const misspellings: [string, string][] = [
  ["Colobmo", "Colombo"],
  ["Colmbo", "Colombo"],
  ["Kolombo", "Colombo"],
  ["petta", "Colombo 11 (Pettah)"],
  ["pettah", "Colombo 11 (Pettah)"],
  ["wellawatte", "Colombo 6 (Wellawatta)"],
  ["Negambo", "Negombo"],
  ["Nigombo", "Negombo"],
  ["Gampha", "Gampaha"],
  ["Kandi", "Kandy"],
  ["Kurunagala", "Kurunegala"],
  ["Kurunagela", "Kurunegala"],
  ["Kurunegalla", "Kurunegala"],
  ["Anuradapura", "Anuradhapura"],
  ["Anuradhpura", "Anuradhapura"],
  ["Polonaruwa", "Polonnaruwa"],
  ["Pollonnaruwa", "Polonnaruwa"],
  ["Trinco", "Trincomalee"],
  ["Trincomale", "Trincomalee"],
  ["Tricomalee", "Trincomalee"],
  ["Batticola", "Batticaloa"],
  ["Baticaloa", "Batticaloa"],
  ["Batticalo", "Batticaloa"],
  ["Katankudy", "Kattankudy"],
  ["Kathankudy", "Kattankudy"],
  ["Kattankudi", "Kattankudy"],
  ["Karthankudy", "Kattankudy"],
  ["Kalmune", "Kalmunai"],
  ["Kalmuni", "Kalmunai"],
  ["Akkaraipatu", "Akkaraipattu"],
  ["Akkaraipathu", "Akkaraipattu"],
  ["Samanthurai", "Sammanthurai"],
  ["Samandurai", "Sammanthurai"],
  ["Jafna", "Jaffna"],
  ["Yalpanam", "Jaffna"],
  ["Vavunia", "Vavuniya"],
  ["Wavuniya", "Vavuniya"],
  ["Putalam", "Puttalam"],
  ["Puthalam", "Puttalam"],
  ["Chillaw", "Chilaw"],
  ["Hambanthota", "Hambantota"],
  ["Rathnapura", "Ratnapura"],
  ["Nuwaraeliya", "Nuwara Eliya"],
  ["Nuweraeliya", "Nuwara Eliya"],
  ["Nuwara Eliy", "Nuwara Eliya"],
  ["Badula", "Badulla"],
  ["Bandarawella", "Bandarawela"],
  ["Mt Lavinia", "Mount Lavinia"],
  ["Mount Lavenia", "Mount Lavinia"],
  ["Dehiwela", "Dehiwala"],
  ["Moratuva", "Moratuwa"],
  ["Panadhura", "Panadura"],
  ["Kaluthara", "Kalutara"],
  ["Beruwela", "Beruwala"],
  ["Mawanalla", "Mawanella"],
  ["Kegalla", "Kegalle"],
  ["Kinniya", "Kinniya"],
  ["Kiniya", "Kinniya"],
  ["Muthur", "Muttur"],
  ["Mullaithivu", "Mullaitivu"],
  ["Killinochchi", "Kilinochchi"],
  ["Moneragala", "Monaragala"],
  ["Dambula", "Dambulla"],
  ["Maharagma", "Maharagama"],
  ["Nugegode", "Nugegoda"],
  ["Kollonnawa", "Kolonnawa"],
  ["Galle", "Galle"],
  ["Gall", "Galle"],
  ["Matera", "Matara"],
  ["Eravoor", "Eravur"],
  ["Valachenai", "Valaichchenai"],
  ["Point Pedru", "Point Pedro"],
  ["Tangalla", "Tangalle"],
  ["Hikaduwa", "Hikkaduwa"],
  ["Kuliyapitya", "Kuliyapitiya"],
  ["Katunayaka", "Katunayake"],
];

describe("the town list", () => {
  it("covers the 25 districts, and names each town once", () => {
    expect(Object.keys(townsByDistrict)).toHaveLength(25);
    expect(new Set(towns.map((town) => town.name)).size).toBe(towns.length);
    expect(towns.every((town) => town.name !== "" && town.name.length <= 80)).toBe(true);
  });

  it("gives every spelling to one town only", () => {
    const spellings = Object.values(townsByDistrict)
      .flatMap((list) => list.split(/[;|]/))
      .map((text) => text.toLowerCase().replace(/[^a-z0-9]/g, ""));
    expect(spellings.filter((text, index) => spellings.indexOf(text) !== index)).toEqual([]);
  });
});

describe("findTowns", () => {
  it("gives every town, in order, when nothing is typed", () => {
    expect(findTowns("  ")).toEqual(towns);
  });

  it("finds a town while it is typed, with its district", () => {
    expect(findTowns("katta")[0]).toEqual({ name: "Kattankudy", district: "Batticaloa" });
    expect(names("kurunagal")[0]).toBe("Kurunegala");
  });

  it.each(misspellings)("finds %s as %s", (typed, town) => {
    expect(names(typed)[0]).toBe(town);
  });

  it("lists the towns of a district by its name", () => {
    const found = findTowns("jaffna");
    expect(found[0]?.name).toBe("Jaffna");
    expect(found.length).toBe(towns.filter((town) => town.district === "Jaffna").length);
  });

  it("finds a Colombo area by its number and its name", () => {
    expect(names("colombo").slice(0, 3)).toEqual([
      "Colombo",
      "Colombo 1 (Fort)",
      "Colombo 2 (Slave Island)",
    ]);
    expect(names("colombo 11")[0]).toBe("Colombo 11 (Pettah)");
  });

  it("finds nothing for a place far from any town, or in another script", () => {
    expect(names("Dubai")).toEqual([]);
    expect(names("London")).toEqual([]);
    expect(names("කොළඹ")).toEqual([]);
  });
});

describe("standardTown", () => {
  it("saves a known town in one spelling", () => {
    expect(standardTown("  KATTANKUDI ")).toBe("Kattankudy");
    expect(standardTown("ja ela")).toBe("Ja-Ela");
    expect(standardTown("Pettah")).toBe("Colombo 11 (Pettah)");
  });

  it("keeps what it does not know, and never guesses", () => {
    for (const text of ["Negambo", "Mabola", "Dubai", "කොළඹ", "Galle කොටුව", ""]) {
      expect(standardTown(text)).toBe(text);
    }
  });
});
