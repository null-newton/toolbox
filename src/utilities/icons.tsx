/**
 * SVG icons for utilities, from the Lucide icon set (`lucide-react`).
 *
 * CONVENTION: every utility's `icon` is an inline SVG element, NOT an emoji.
 * Lucide icons default to `stroke="currentColor"`, so they inherit the
 * surrounding text color (e.g. the active/hover state in the sidebar).
 *
 * To add a new utility icon: pick one from https://lucide.dev/icons, import
 * it below, and export an element with `className="size-5"` for consistent
 * sizing. Reference it from src/utilities/index.ts.
 */
import {
  Aperture,
  Gift,
  CaseSensitive,
  Route,
  Download,
  QrCode,
  Clock,
  Goal,
  Clapperboard,
  UtensilsCrossed,
  Laugh,
  Film,
  Dices,
  SunMedium,
  Send,
  Maximize2,
  ScanLine,
  CloudSun,
  MicVocal,
  Images,
  Captions,
  Landmark,
  Radar,
  ChartPie,
  ChartCandlestick,
  LibraryBig,
  Signpost,
  Fuel,
  FileScan,
  Hourglass,
  Braces,
  Binary,
  KeyRound,
  Regex,
  CalendarClock,
  Palette,
  Telescope,
  SquareUserRound,
} from 'lucide-react'

export const textCaseIcon = <CaseSensitive className="size-5" />
export const jsonIcon = <Braces className="size-5" />
export const base64Icon = <Binary className="size-5" />
export const jwtIcon = <KeyRound className="size-5" />
export const regexIcon = <Regex className="size-5" />
export const cronIcon = <CalendarClock className="size-5" />
export const colourIcon = <Palette className="size-5" />
export const countdownBoardIcon = <Hourglass className="size-5" />
export const starMapIcon = <Telescope className="size-5" />
export const routeIcon = <Route className="size-5" />
export const routePlannerIcon = <Signpost className="size-5" />
export const downloadIcon = <Download className="size-5" />
export const qrCodeIcon = <QrCode className="size-5" />
export const clockIcon = <Clock className="size-5" />
export const soccerIcon = <Goal className="size-5" />
export const moviesIcon = <Clapperboard className="size-5" />
export const mealPlannerIcon = <UtensilsCrossed className="size-5" />
export const memeStudioIcon = <Laugh className="size-5" />
export const videoEditorIcon = <Film className="size-5" />
export const greenscreenIcon = <SquareUserRound className="size-5" />
export const boardGameIcon = <Dices className="size-5" />
export const solarRoofIcon = <SunMedium className="size-5" />
export const fileTransferIcon = <Send className="size-5" />
export const imageUpscalerIcon = <Maximize2 className="size-5" />
export const backgroundRemoverIcon = <ScanLine className="size-5" />
export const stripLibraryIcon = <LibraryBig className="size-5" />
export const stockForecastIcon = <ChartCandlestick className="size-5" />
export const bankViewerIcon = <Landmark className="size-5" />
export const subscriptionRadarIcon = <Radar className="size-5" />
export const expensesIcon = <ChartPie className="size-5" />
export const weatherIcon = <CloudSun className="size-5" />
export const fuelPricesIcon = <Fuel className="size-5" />
export const songListenerIcon = <MicVocal className="size-5" />
export const imageToolboxIcon = <Images className="size-5" />
export const lightroomPresetsIcon = <Aperture className="size-5" />
export const subtitleStudioIcon = <Captions className="size-5" />

export const wishlistIcon = <Gift className="size-5" />
export const bulkScannerIcon = <FileScan className="size-5" />
