/**
 * HOLM Central web imagery, films and floor plans.
 *
 * Every image here is an architectural RENDER from HOLM Developments'
 * marketing gallery, not a photograph: the project is off-plan (Q2 2029), and
 * each frame says so through `origin`. The floor plans are the developer's
 * supplemental three-sheet plan. The films are developer visualisations.
 *
 * Added on 12 December 2026 on the owner's instruction to publish the supplied
 * HOLM photos and videos. See docs/media-rights.md for the record and what is
 * still not on file.
 */
import type { Project, ProjectCuratedImage, ProjectImagery } from "./project-types";

const IMAGES = "/images/holm-central";
const FILMS = "/videos/holm-central";

function render(
  id: string,
  caption: string,
  alt: string,
  ratios: ProjectCuratedImage["ratios"] = ["3x2"],
): ProjectCuratedImage {
  return { id, dir: IMAGES, caption, alt, ratios, origin: "render" };
}

const TWIN_TOWERS = render(
  "twin-towers",
  "Twin towers and pool court",
  "HOLM Central’s two towers frame the landscaped pool courtyard",
  ["16x9", "3x2"],
);

const STREET_ELEVATION = render(
  "street-elevation",
  "Street elevation",
  "Rounded balcony edges and the glazed podium at the street corner",
  ["3x2", "4x5"],
);

export const HOLM_CENTRAL_IMAGERY: ProjectImagery = {
  hero: TWIN_TOWERS,
  gallery: [
    STREET_ELEVATION,
    render("courtyard", "Pool courtyard", "Curved balconies look onto pools and planted paths"),
    render("podium-aerial", "Landscaped podium from above", "The pool and planted gardens between the two towers"),
    render("terraces-at-dusk", "Terraces at dusk", "Terraces and illuminated residences around the pool at dusk"),
    render("garden", "Podium gardens", "A garden with planting beds, winding paths and seating"),
    render("lobby", "Lobby", "A wood-lined lobby with curved sofas and a double-height space"),
    render("bedroom", "Bedroom", "A furnished bedroom with full-height windows and neutral finishes"),
    render("dining", "Dining area", "A circular dining table beside the fitted kitchen", ["4x5"]),
    render("fitness-centre", "Fitness centre", "Gym equipment beside the glazed side of the fitness room"),
  ],
  cards: [STREET_ELEVATION],
  details: [],
  banners: [TWIN_TOWERS],
  attribution: [
    { text: "Renders: HOLM Developments marketing gallery", href: "https://www.holm.ae/project?slug=holm-central" },
  ],
};

export const HOLM_CENTRAL_FLOOR_PLANS: NonNullable<Project["floorPlans"]> = [
  "First floor and shared amenity deck",
  "Typical even floors · Levels 2, 4, 6 and 8",
  "Typical odd floors · Levels 3, 5 and 7",
].map((label, index) => ({
  label,
  src: `${IMAGES}/floor-plan-${index + 1}.jpg`,
  width: 1700,
  height: 956,
}));

export const HOLM_CENTRAL_FILMS: NonNullable<Project["projectFilms"]> = [
  {
    title: "HOLM Central project film · excerpt",
    description: "HOLM Developments’ architectural visualisation of the proposed residences and amenities.",
    src: `${FILMS}/project-film.mp4`,
    poster: `${FILMS}/project-film-poster.jpg`,
    width: 1280,
    height: 640,
  },
  {
    title: "Around the pool and gardens",
    description: "A short developer render of the landscaping and shared podium between the towers.",
    src: `${FILMS}/podium-film.mp4`,
    poster: `${FILMS}/podium-film-poster.jpg`,
    width: 576,
    height: 1024,
  },
];
