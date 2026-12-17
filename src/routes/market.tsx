import { useCallback, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { RegistryRoomStage } from "@/components/rooms/RegistryRoomStage";
import { RadarStoreOverlay, type RadarStorePanel } from "@/features/radarstore/RadarStoreOverlay";

export const Route = createFileRoute("/market")({
  head: () => ({
    meta: [
      { title: "RADARStore — Premium Showroom" },
      {
        name: "description",
        content:
          "RADARStore: the RADARCharts commercial environment — RADAR Services, RADAR Wallet and the live RADAR billboard.",
      },
    ],
  }),
  component: RADARStoreEntry,
});

function RADARStoreEntry() {
  const [panel, setPanel] = useState<RadarStorePanel>(null);

  const onHotspotActivate = useCallback((hotspotId: string) => {
    if (hotspotId === "hs-store-services") {
      setPanel("services");
      return true;
    }
    if (hotspotId === "hs-store-wallet") {
      setPanel("wallet");
      return true;
    }
    return false;
  }, []);

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden">
      <RegistryRoomStage roomId="radarstore" onHotspotActivate={onHotspotActivate} />
      <RadarStoreOverlay panel={panel} onPanelChange={setPanel} />
    </div>
  );
}
