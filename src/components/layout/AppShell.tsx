import { Suspense, lazy, useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import {
  Compass,
  LayoutGrid,
  Map as MapIcon,
  MonitorSmartphone,
  Moon,
  Search,
  Settings,
  SkipForward,
  Sun,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { MochiCompanion } from "@/components/mochi/MochiCompanion";
import { RadarSitePreloader } from "@/components/loading/RadarSitePreloader";
import { StudioFloorplanMap } from "@/components/hallway/StudioFloorplanMap";
import { StudioFrameProvider } from "@/components/layout/StudioFrameProvider";
import { useStudioFrame } from "@/components/layout/StudioFrameContext";
import { type StudioDoorway } from "@/config/hallwayRegistry";
import { studioAudio, type StudioAudioSnapshot } from "@/lib/studioAudio";
import { useTheme, type ThemeMode } from "@/lib/theme";

// three.js is ~1 MB. The wing passage is only mounted when a visitor walks into
// a wing, so it is split out of the entry chunk and fetched on demand.
const WingPassage3D = lazy(() =>
  import("@/components/hallway/WingPassage3D").then((m) => ({ default: m.WingPassage3D })),
);