// Font Awesome (build 178, asked for by name: "use fontawesome"). Its
// stylesheet is imported once in app/layout.tsx. Import icons from here.
import { createElement, memo } from "react";
import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";

/** One icon (build 214). This used to be the library's own React component,
 *  which rebuilds its SVG from a description on every draw — with ~400 icons
 *  on the Tasks page that was about an eighth of every tab switch. An icon is
 *  one path, so it is drawn directly and never redrawn unless it changes. The
 *  markup and classes are the library's, so its stylesheet still sizes it. */
export const Fa = memo(function Fa({ icon, className }: { icon: IconDefinition; className?: string }) {
  const [w, h, , , d] = icon.icon;
  return createElement(
    "svg",
    {
      "aria-hidden": true,
      focusable: false,
      "data-prefix": icon.prefix,
      "data-icon": icon.iconName,
      className: `svg-inline--fa fa-${icon.iconName}${className ? ` ${className}` : ""}`,
      role: "img",
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: `0 0 ${w} ${h}`,
    },
    ...(Array.isArray(d) ? d : [d]).map((path, i) => createElement("path", { key: i, fill: "currentColor", d: path }))
  );
});

export {
  faWheatAwn, faHammer, faPalette, faGears, faGraduationCap, faSuitcaseRolling,
  faSeedling, faIndustry, faMasksTheater, faCompass, faScrewdriverWrench, faPaw, faScroll,
  faLeaf, faWater, faFire, faHorse, faScaleBalanced, faCrown,
  faAnglesDown, faArrowDown, faArrowLeft, faArrowUp, faArrowUpRightFromSquare, faEllipsis, faForwardStep, faXmark,
  faHouse, faCalculator, faCoins, faChevronDown, faClockRotateLeft, faChevronRight, faEye, faLandmark, faLink, faListCheck, faMinus, faPlus,
  faRotate, faShip, faTriangleExclamation, faUmbrellaBeach, faUsers,
} from "@fortawesome/free-solid-svg-icons";
