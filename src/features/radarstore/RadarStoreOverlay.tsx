import { useCallback, useEffect, useState } from "react";
import { ServicesPanel } from "./ServicesPanel";
import { WalletPanel } from "./WalletPanel";
import { Billboard } from "./Billboard";
import { getRadarWallet } from "./wallet.functions";

export type RadarStorePanel = "services" | "wallet" | null;

/**
 * RADARStore overlay layer — mounted over the existing RegistryRoomStage.
 * The 3D room stays the authority for the environment; this layer only
 * renders the Services and Wallet interfaces and the billboard strip.
 */
export function RadarStoreOverlay({
  panel,
  onPanelChange,
}: {
  panel: RadarStorePanel;
  onPanelChange: (p: RadarStorePanel) => void;
}) {
  const [balanceMilli, setBalanceMilli] = useState<number | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [pendingServiceId, setPendingServiceId] = useState<string | null>(null);

  const refreshWallet = useCallback(async () => {
    try {
      const res = await getRadarWallet();
      if ("authenticated" in res && res.authenticated) {
        setSignedIn(true);
        setBalanceMilli(res.balanceMilli);
      } else {
        setSignedIn(false);
        setBalanceMilli(null);
      }
    } catch {
      setSignedIn(false);
      setBalanceMilli(null);
    }
  }, []);

  useEffect(() => {
    void refreshWallet();
  }, [refreshWallet]);

  // Escape closes the open panel (the room's own Escape handling is untouched
  // because the panel stops propagation while it is open).
  useEffect(() => {
    if (!panel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onPanelChange(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [panel, onPanelChange]);

  return (
    <>
      {!panel && (
        <Billboard
          onSelectService={(serviceId) => {
            setPendingServiceId(serviceId);
            onPanelChange("services");
          }}
        />
      )}

      {panel === "services" && (
        <ServicesPanel
          onClose={() => onPanelChange(null)}
          balanceMilli={balanceMilli}
          signedIn={signedIn}
          onPurchased={() => void refreshWallet()}
          onFundWallet={(serviceId) => {
            setPendingServiceId(serviceId);
            onPanelChange("wallet");
          }}
        />
      )}

      {panel === "wallet" && (
        <WalletPanel
          onClose={() => onPanelChange(null)}
          pendingServiceId={pendingServiceId}
          onFunded={() => {
            void refreshWallet();
            if (pendingServiceId) onPanelChange("services");
          }}
        />
      )}
    </>
  );
}
