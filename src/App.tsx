import { useState } from "react";
import { MainMenu } from "./ui/Menu";
import { HeroSelect } from "./ui/HeroSelect";
import { GameView } from "./ui/GameView";
import type { Settings, Loadout } from "./game/sim/game";

const DEFAULTS: Settings = { difficulty: 1, tempo: "quick", gore: 2, quality: "high", volume: .7, sens: 1 };

function load(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem("ash.settings") ?? "{}") }; } catch { return DEFAULTS; }
}

export default function App() {
  const [screen, setScreen] = useState<"menu" | "select" | "game">("menu");
  const [settings, setS] = useState<Settings>(load);
  const [loadout, setLoadout] = useState<Loadout | null>(null);
  const setSettings = (s: Settings) => {
    setS(s);
    try { localStorage.setItem("ash.settings", JSON.stringify(s)); } catch { /* storage unavailable */ }
  };
  return (
    <div className="h-screen w-screen overflow-hidden bg-black">
      {screen === "menu" && <MainMenu settings={settings} setSettings={setSettings} onPlay={() => setScreen("select")} />}
      {screen === "select" && <HeroSelect onBack={() => setScreen("menu")} onStart={(l) => { setLoadout(l); setScreen("game"); }} />}
      {screen === "game" && loadout && (
        <GameView settings={settings} setSettings={setSettings} loadout={loadout} onExit={(again) => setScreen(again ? "select" : "menu")} />
      )}
    </div>
  );
}
