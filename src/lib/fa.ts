// Font Awesome (build 178, asked for by name: "use fontawesome"). Its
// stylesheet is imported once in app/layout.tsx; this switches off the
// runtime copy the library would otherwise inject, which makes icons flash
// full-size on first paint. Import icons from here so the switch always runs.
import { config } from "@fortawesome/fontawesome-svg-core";

config.autoAddCss = false;

export { FontAwesomeIcon as Fa } from "@fortawesome/react-fontawesome";
export {
  faAnglesDown, faArrowDown, faArrowLeft, faArrowUp, faArrowUpRightFromSquare, faEllipsis, faForwardStep, faXmark,
  faCalculator, faCoins, faChevronDown, faClockRotateLeft, faChevronRight, faEye, faLandmark, faLink, faListCheck, faMinus, faPlus,
  faRotate, faShip, faTriangleExclamation, faUmbrellaBeach, faUsers,
} from "@fortawesome/free-solid-svg-icons";
