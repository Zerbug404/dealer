# 0041 A searchable town list for the City field

Date: 2026-12-28 · Status: building approved by the founder on 28 December ("Build the list, no editing page"). The merge needs its own approval. No database change.

## Context

City was free text, so one town was saved in several spellings.

## Decision

1. **City suggests Sri Lankan towns while someone types,** each with its district, also when the name is misspelt. Typing a district lists its towns. It is one field, not a district and then a town, so nobody has to know the district first.
2. **Any other place can still be typed.** A strict list would stop a business whose town is missing.
3. **The server saves a known town in one spelling** ("Kattankudi" becomes Kattankudy). It never turns a near miss into a guess: "Negambo" is saved as typed unless Negombo is picked.
4. **The list is a file in the code** (`src/modules/accounts/town-list.ts`), changed by a pull request. A Super Admin page for it waits until towns are added more than about once a month.
5. **City stays plain text,** so there is no migration, and saved cities do not change until their owner edits them. Filtering by district would need a stored district.
6. **No country field:** DEALER is for Sri Lanka only.

## The list

It has every municipal and urban council town in the Election Commission's list, the district capitals, and well-known towns: 438 in all. Names and spellings started from a public list (MIT, credited in the file). 37 of its districts were wrong and were corrected by hand. The interface is in English, so Sinhala and Tamil names are left out.
