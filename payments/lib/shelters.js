"use strict";
// Pet -> shelter attribution.
// The demo pets are synthetic, so the shelters are labelled demo shelters and the ids are
// obviously placeholders. In production each row maps to a real PetFinder.my RescuerID
// from the adoption dataset, which is the join key PetFinder.my already publishes.

const SHELTERS = {
  "R-DEMO-01": { id: "R-DEMO-01", name: "Demo shelter 1 (Kuala Lumpur)", city: "Kuala Lumpur" },
  "R-DEMO-02": { id: "R-DEMO-02", name: "Demo shelter 2 (Selangor)", city: "Selangor" },
  "R-DEMO-03": { id: "R-DEMO-03", name: "Demo shelter 3 (Penang)", city: "Penang" },
  "R-DEMO-04": { id: "R-DEMO-04", name: "Demo shelter 4 (Johor)", city: "Johor" },
};

const PET_SHELTER = {
  luna: "R-DEMO-01", milo: "R-DEMO-02", bella: "R-DEMO-03", oreo: "R-DEMO-01",
  rocky: "R-DEMO-02", suri: "R-DEMO-03", coco: "R-DEMO-04", tiger: "R-DEMO-04",
};

function shelterForPet(petId) {
  const id = PET_SHELTER[petId] || "R-DEMO-01";
  return SHELTERS[id];
}

module.exports = { SHELTERS, PET_SHELTER, shelterForPet };
