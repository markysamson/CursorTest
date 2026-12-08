"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ChanceCardButton, ChanceCardInbox } from "@/components/admin/ChanceCards";
import { ClouderaLogo } from "@/components/brand/ClouderaLogo";
import { PhotoLightbox, type LightboxItem } from "@/components/admin/PhotoLightbox";
import { SelfieGallery } from "@/components/admin/SelfieGallery";
import { PropertyColorBar } from "@/components/PropertyColor";
import { RunMapLazy } from "@/components/maps/RunMapLazy";
import type { AdminChanceCard } from "@/lib/chance-types";
import { BOARD_SET_CONFIG, getBoardSetConfig, normalizeBoardSet, type BoardSetId } from "@/lib/board-sets";
import { COLOR_GROUP_STYLES } from "@/lib/locations-data";
import type { MapPropertyMarker, MapTeamMarker } from "@/lib/map-types";

type Team = { id: string; name: string; leaderName: string; balance: number };
type Game = {
  id: string;
  name: string;
  boardSet: BoardSetId;
  status: "SETUP" | "ACTIVE" | "FINISHED";
  startingBalance: number;
  geofenceRadiusM: number;
  showTeamMap?: boolean;
};
type Ownership = {
  id: string;
  teamId: string;
  selfiePath: string;
  purchasedAt: string;
  team: { name: string };
  location: { name: string; colorGroup: string };
};
type Visit = {
  id: string;
  visitType: string;
  amount: number;
  createdAt: string;
  selfiePath: string | null;
  team: { name: string };
  location: { name: string };
};
type Dashboard = {
  game: (Game & {
    teams: Team[];
    ownerships: Ownership[];
    visits: Visit[];
  }) | null;
  leaderboard: (Team & {
    propertiesOwned: number;
    unvisitedCount: number;
    endPenalty: number;
    projectedBalance: number;
  })[];
  mapProperties: MapPropertyMarker[];
  mapTeams: MapTeamMarker[];
  teamsWithoutLocation: { id: string; name: string; leaderName: string }[];
  boardStopCounts?: Partial<Record<BoardSetId, number>>;
  chanceCards?: AdminChanceCard[];
};

function formatMoney(amount: number) {
  return amount < 0 ? `-£${Math.abs(amount)}` : `£${amount}`;
}

function parseBudget(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isInteger(n) && n >= 100 && n <= 100000 ? n : Number.NaN;
}

function randomPin() {
  const [n] = crypto.getRandomValues(new Uint32Array(1));
  return String(1000 + (n % 9000));
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [teamForm, setTeamForm] = useState(() => ({ name: "", pin: randomPin() }));
  const [createdTeam, setCreatedTeam] = useState<{ name: string; pin: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [propertyTeamId, setPropertyTeamId] = useState<string>("ALL");
  const [lightbox, setLightbox] = useState<{ items: LightboxItem[]; index: number } | null>(null);
  const [newGameBoard, setNewGameBoard] = useState<BoardSetId>("LONDON_FULL");
  const [newGameBudget, setNewGameBudget] = useState("");
  const [budgetInput, setBudgetInput] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/dashboard");
    if (res.status === 401) {
      router.replace("/admin/login");
      return;
    }
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setError(j.error ?? "Failed to load dashboard");
      return;
    }
    setError(null);
    setData(await res.json());
  }, [router]);

  useEffect(() => {
    const boot = window.setTimeout(() => void load(), 0);
    const t = window.setInterval(() => void load(), 8000);
    return () => {
      window.clearTimeout(boot);
      window.clearInterval(t);
    };
  }, [load]);

  async function createTeam(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/admin/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(teamForm),
    });
    setBusy(false);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      alert(j.error ?? "Could not create team");
      return;
    }
    setCreatedTeam({ name: teamForm.name, pin: teamForm.pin });
    setTeamForm({ name: "", pin: randomPin() });
    load();
  }

  async function setGameStatus(status: Game["status"]) {
    await fetch("/api/admin/game", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    load();
  }

  async function createNewGame() {
    if (!confirm("Start a fresh game? Final scores for this run stay in the history below.")) {
      return;
    }
    const budget = parseBudget(newGameBudget);
    if (Number.isNaN(budget)) {
      alert("Starting budget must be a whole number between £100 and £100,000, or blank for the board default.");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/admin/game", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        boardSet: newGameBoard,
        ...(budget != null ? { startingBalance: budget } : {}),
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      alert(j.error ?? "Could not create game");
      return;
    }
    setNewGameBudget("");
    load();
  }

  async function saveBudget(value: number) {
    setBusy(true);
    const res = await fetch("/api/admin/game", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startingBalance: value }),
    });
    setBusy(false);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      alert(j.error ?? "Could not change the starting budget");
      return;
    }
    setBudgetInput(null);
    load();
  }

  async function setBoardSet(boardSet: BoardSetId) {
    setBudgetInput(null);
    const res = await fetch("/api/admin/game", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ boardSet }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      alert(j.error ?? "Could not change board");
      return;
    }
    load();
  }

  async function removeTeam(id: string) {
    if (!confirm("Remove this team?")) return;
    await fetch(`/api/admin/teams/${id}`, { method: "DELETE" });
    load();
  }

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.replace("/admin/login");
  }

  if (!data) {
    return (
      <main className="flex min-h-screen items-center justify-center font-medium text-cloudera-gray">
        {error ?? "Loading manager console…"}
      </main>
    );
  }

  const { game, leaderboard, mapProperties, mapTeams, teamsWithoutLocation, boardStopCounts, chanceCards = [] } = data;
  const pendingChanceReviews = chanceCards.reduce(
    (count, card) => count + card.submissions.filter((submission) => submission.status === "PENDING").length,
    0,
  );

  if (!game) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-4">
        <ClouderaLogo href="/" size="sm" />
        <h1 className="mt-6 text-xl font-bold text-cloudera-navy">No game in the database</h1>
        <p className="mt-2 text-center text-sm font-medium text-cloudera-gray">
          Run seed on the server:{" "}
          <code className="text-xs">cd /opt/monopoly-run/CursorTest && npm run setup:prod</code>
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="btn-primary mt-6 rounded-xl px-4 py-2 text-sm"
        >
          Retry
        </button>
      </main>
    );
  }

  const visibleOwnerships =
    propertyTeamId === "ALL" ? game.ownerships : game.ownerships.filter((o) => o.teamId === propertyTeamId);
  const ownershipPhotos: LightboxItem[] = visibleOwnerships.map((o) => ({
    src: o.selfiePath,
    title: o.location.name,
    subtitle: `Owned by ${o.team.name} · bought ${new Date(o.purchasedAt).toLocaleString()}`,
  }));

  const boardSet = normalizeBoardSet(game.boardSet);
  const boardCfg = getBoardSetConfig(boardSet);

  return (
    <main className="mx-auto min-h-screen max-w-6xl bg-white px-4 py-8 md:px-8">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-cloudera-border pb-6">
        <div>
          <ClouderaLogo href="/" size="sm" />
          <p className="mt-3 text-xs font-bold uppercase tracking-widest text-cloudera-blue">
            Manager console
          </p>
          <h1 className="text-3xl font-bold text-cloudera-navy">{game.name}</h1>
          <p className="text-sm font-medium text-cloudera-gray">
            Status:{" "}
            <span className="font-bold uppercase tracking-wide text-cloudera-orange-dark">
              {game.status}
            </span>
            · Board:{" "}
            <span className="font-semibold text-cloudera-navy">{boardCfg.label}</span>
            · Geofence {game.geofenceRadiusM}m · Start balance £{game.startingBalance}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ChanceCardButton
            gameStatus={game.status}
            teamCount={game.teams.length}
            pendingCount={pendingChanceReviews}
            onSent={() => void load()}
          />
          <a href="/rules" className="btn-secondary rounded-xl px-4 py-2 text-sm font-semibold">
            Rules
          </a>
          <a
            href="/admin/properties"
            className="btn-secondary rounded-xl px-4 py-2 text-sm font-semibold"
          >
            Properties
          </a>
          <a
            href="/admin/config"
            className="btn-secondary rounded-xl px-4 py-2 text-sm font-semibold"
          >
            Run settings
          </a>
          {game.status === "SETUP" && (
            <button
              type="button"
              onClick={() => setGameStatus("ACTIVE")}
              className="btn-primary rounded-xl px-4 py-2 text-sm"
            >
              Start run
            </button>
          )}
          {game.status === "ACTIVE" && (
            <button
              type="button"
              onClick={() => setGameStatus("FINISHED")}
              className="btn-primary rounded-xl px-4 py-2 text-sm"
            >
              End run &amp; show final scores
            </button>
          )}
          {game.status === "FINISHED" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void createNewGame()}
              className="btn-primary rounded-xl px-4 py-2 text-sm disabled:opacity-60"
            >
              Create new game
            </button>
          )}
          <button type="button" onClick={logout} className="btn-secondary rounded-xl px-4 py-2 text-sm">
            Log out
          </button>
        </div>
      </header>

      <ChanceCardInbox cards={chanceCards} teams={game.teams} onChanged={() => void load()} />

      {game.status === "FINISHED" && (
        <section className="board-card mb-6 rounded-2xl border-cloudera-blue/30 bg-cloudera-blue-soft p-6">
          <h2 className="text-lg font-bold text-cloudera-navy">Run complete</h2>
          <p className="mt-1 text-sm font-medium text-cloudera-gray">
            Final scores are below. Choose a board for the next run, then create a new game to add teams
            and start again.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(BOARD_SET_CONFIG) as BoardSetId[]).map((id) => {
              const cfg = BOARD_SET_CONFIG[id];
              const selected = newGameBoard === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setNewGameBoard(id)}
                  className={`rounded-2xl border p-4 text-left transition ${
                    selected
                      ? "border-cloudera-orange bg-white ring-2 ring-cloudera-orange/30"
                      : "border-cloudera-border bg-white/80 hover:border-cloudera-blue"
                  }`}
                >
                  <p className="font-bold text-cloudera-navy">{cfg.label}</p>
                  <p className="mt-1 text-sm font-medium text-cloudera-gray">{cfg.subtitle}</p>
                  <p className="mt-2 text-xs font-semibold text-cloudera-orange-dark">
                    {boardStopCounts?.[id] ?? cfg.stopCount} properties · {cfg.suggestedDuration}
                  </p>
                </button>
              );
            })}
          </div>
          <div className="mt-4 max-w-sm">
            <label htmlFor="new-game-budget" className="block text-xs font-semibold text-cloudera-navy">
              Starting budget per team (optional)
            </label>
            <input
              id="new-game-budget"
              type="number"
              inputMode="numeric"
              min={100}
              max={100000}
              step={50}
              placeholder={`£${BOARD_SET_CONFIG[newGameBoard].startingBalance} (board default)`}
              value={newGameBudget}
              onChange={(e) => setNewGameBudget(e.target.value)}
              className="input-field mt-1 w-full py-2 text-sm"
            />
            <p className="mt-1 text-xs font-medium text-cloudera-gray">
              Leave blank to use the board default of £{BOARD_SET_CONFIG[newGameBoard].startingBalance}.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void createNewGame()}
            className="btn-primary mt-4 rounded-xl px-5 py-2.5 text-sm disabled:opacity-60"
          >
            {busy ? "Creating…" : "Create new game with selected board"}
          </button>
        </section>
      )}

      {game.status === "SETUP" && (
        <section className="board-card mb-6 rounded-2xl p-6">
          <h2 className="text-lg font-bold text-cloudera-navy">Choose board</h2>
          <p className="mt-1 text-sm font-medium text-cloudera-gray">
            Pick the route before you start the run. Teams will only see properties on the selected board.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(BOARD_SET_CONFIG) as BoardSetId[]).map((id) => {
              const cfg = BOARD_SET_CONFIG[id];
              const selected = boardSet === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setBoardSet(id)}
                  className={`rounded-2xl border p-4 text-left transition ${
                    selected
                      ? "border-cloudera-orange bg-cloudera-orange-soft ring-2 ring-cloudera-orange/30"
                      : "border-cloudera-border bg-white hover:border-cloudera-blue"
                  }`}
                >
                  <p className="font-bold text-cloudera-navy">{cfg.label}</p>
                  <p className="mt-1 text-sm font-medium text-cloudera-gray">{cfg.subtitle}</p>
                  <p className="mt-2 text-xs font-semibold text-cloudera-orange-dark">
                    {boardStopCounts?.[id] ?? cfg.stopCount} properties · {cfg.suggestedDuration} · £{cfg.startingBalance} start ·{" "}
                    {cfg.geofenceRadiusM}m geofence
                  </p>
                </button>
              );
            })}
          </div>
          <div className="mt-5 border-t border-cloudera-border pt-4">
            <label htmlFor="starting-budget" className="block text-sm font-bold text-cloudera-navy">
              Starting budget per team
            </label>
            <p className="mt-1 text-xs font-medium text-cloudera-gray">
              {boardCfg.label} defaults to £{boardCfg.startingBalance}. Set a different amount to override it
              for this run. It applies to every team, including any you add later, and can&apos;t be changed
              once the run starts.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <div className="flex w-36 items-center gap-2">
                <span className="text-sm font-semibold text-cloudera-navy">£</span>
                <input
                  id="starting-budget"
                  type="number"
                  inputMode="numeric"
                  min={100}
                  max={100000}
                  step={50}
                  value={budgetInput ?? String(game.startingBalance)}
                  onChange={(e) => setBudgetInput(e.target.value)}
                  className="input-field min-w-0 flex-1 py-2 text-sm"
                />
              </div>
              <button
                type="button"
                disabled={busy || budgetInput == null}
                onClick={() => {
                  const value = parseBudget(budgetInput ?? "");
                  if (value == null || Number.isNaN(value)) {
                    alert("Enter a whole number between £100 and £100,000.");
                    return;
                  }
                  void saveBudget(value);
                }}
                className="btn-primary rounded-xl px-4 py-2 text-sm disabled:opacity-50"
              >
                Save budget
              </button>
              {game.startingBalance !== boardCfg.startingBalance && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void saveBudget(boardCfg.startingBalance)}
                  className="btn-secondary rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50"
                >
                  Reset to £{boardCfg.startingBalance}
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="board-card board-card-accent mb-6 rounded-2xl p-6">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-cloudera-navy">Live map</h2>
            <p className="text-sm font-medium text-cloudera-gray">
              Coloured dots are Monopoly properties, each ringed by its GPS check-in area (
              {game.geofenceRadiusM}m). Bigger dots are team leaders&apos; latest GPS positions
              (updates when teams are logged in on mobile).
            </p>
          </div>
          <p className="text-xs font-medium text-cloudera-gray">
            {mapTeams.length} team{mapTeams.length === 1 ? "" : "s"} on map · {mapProperties.length}{" "}
            properties
          </p>
        </div>
        <RunMapLazy
          properties={mapProperties}
          teams={mapTeams}
          geofenceRadiusM={game.geofenceRadiusM}
          frame="board"
          heightClassName="h-[70vh] min-h-[32rem]"
        />
        {teamsWithoutLocation.length > 0 && (
          <p className="mt-3 text-xs font-semibold text-cloudera-orange-dark">
            No GPS yet:{" "}
            {teamsWithoutLocation.map((t) => `${t.name} (${t.leaderName})`).join(", ")}. Team leaders
            must open the team app, allow location, and see a GPS lock — then refresh every ~12s.
          </p>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="board-card rounded-2xl p-6">
          <h2 className="text-lg font-bold text-cloudera-navy">
            {game.status === "FINISHED" ? "Teams (final run)" : "Create team"}
          </h2>
          {game.status === "FINISHED" && (
            <p className="mt-1 text-sm font-medium text-cloudera-gray">
              Create a new game above to register teams for the next run.
            </p>
          )}
          {game.status !== "FINISHED" && (
          <form onSubmit={createTeam} className="mt-4 grid gap-3">
            <input
              placeholder="Team name"
              className="input-field py-2 text-sm"
              value={teamForm.name}
              onChange={(e) => setTeamForm((f) => ({ ...f, name: e.target.value }))}
              required
            />
            <div>
              <label htmlFor="team-pin" className="block text-xs font-semibold text-cloudera-navy">
                Team PIN
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="team-pin"
                  placeholder="4–12 digit PIN"
                  inputMode="numeric"
                  className="input-field min-w-0 flex-1 py-2 text-sm"
                  value={teamForm.pin}
                  onChange={(e) => setTeamForm((f) => ({ ...f, pin: e.target.value }))}
                  pattern="\d{4,12}"
                  required
                />
                <button
                  type="button"
                  onClick={() => setTeamForm((f) => ({ ...f, pin: randomPin() }))}
                  className="btn-secondary shrink-0 rounded-xl px-3 py-2 text-xs font-semibold"
                >
                  New random PIN
                </button>
              </div>
              <p className="mt-1 text-xs font-medium text-cloudera-gray">
                A random 4-digit PIN is filled in. Type your own to replace it.
              </p>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="btn-primary rounded-xl py-2 text-sm disabled:opacity-50"
            >
              Add team
            </button>
            {createdTeam && (
              <p className="rounded-xl border border-cloudera-blue/40 bg-cloudera-blue-soft px-3 py-2 text-sm font-medium text-cloudera-navy">
                {createdTeam.name} created. PIN: <strong>{createdTeam.pin}</strong>. Pass this to the team
                leader. It is not shown again.
              </p>
            )}
          </form>
          )}
          <ul className="mt-6 space-y-2">
            {game.teams.map((t) => (
              <li
                key={t.id}
                className="flex items-center justify-between rounded-xl border border-cloudera-border bg-cloudera-muted/60 px-3 py-2 text-sm"
              >
                <div>
                  <p className="font-semibold text-cloudera-navy">{t.name}</p>
                  <p className="font-medium text-cloudera-gray">Leader: {t.leaderName} · £{t.balance}</p>
                </div>
                {game.status !== "FINISHED" && (
                  <button
                    type="button"
                    onClick={() => removeTeam(t.id)}
                    className="text-xs text-red-600 hover:text-red-700"
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="board-card rounded-2xl p-6">
          <h2 className="text-lg font-bold text-cloudera-navy">
            {game.status === "FINISHED" ? "Final scores" : "Live leaderboard"}
          </h2>
          {game.status !== "FINISHED" && (
            <p className="mt-1 text-xs font-medium text-cloudera-gray">
              &quot;If ended now&quot; is the kitty after the missed-visit penalty (1.5× rent) for every
              property a team hasn&apos;t visited or passed.
            </p>
          )}
          <div className="mt-4 flex justify-end gap-4 px-4 text-[11px] font-bold uppercase tracking-wide text-cloudera-gray">
            <span className="w-20 text-right">{game.status === "FINISHED" ? "Final" : "Now"}</span>
            {game.status !== "FINISHED" && <span className="w-24 text-right">If ended now</span>}
          </div>
          <ol className="mt-1 space-y-2">
            {leaderboard.map((t, i) => (
              <li
                key={t.id}
                className="flex items-center justify-between rounded-xl border border-cloudera-border bg-cloudera-muted/60 px-4 py-3"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-cloudera-blue-soft text-sm font-bold text-cloudera-navy">
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-semibold text-cloudera-navy">{t.name}</p>
                    <p className="text-xs font-medium text-cloudera-gray">
                      {t.propertiesOwned} properties · {t.leaderName}
                    </p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <p className="w-20 text-right text-lg font-bold text-cloudera-orange-dark">
                    {formatMoney(t.balance)}
                  </p>
                  {game.status !== "FINISHED" && (
                    <div className="w-24 text-right">
                      <p
                        className={`text-lg font-bold ${
                          t.projectedBalance < 0 ? "text-red-600" : "text-cloudera-navy"
                        }`}
                      >
                        {formatMoney(t.projectedBalance)}
                      </p>
                      <p className="text-[11px] font-medium text-cloudera-gray">
                        {t.unvisitedCount === 0
                          ? "all visited"
                          : `${t.unvisitedCount} missed · -£${t.endPenalty}`}
                      </p>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="board-card rounded-2xl p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold text-cloudera-navy">Property map</h2>
            <p className="text-xs font-medium text-cloudera-gray">
              {visibleOwnerships.length} of {game.ownerships.length} properties owned
            </p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Show properties for team">
            {[{ id: "ALL", name: "All teams" }, ...game.teams].map((t) => {
              const n =
                t.id === "ALL"
                  ? game.ownerships.length
                  : game.ownerships.filter((o) => o.teamId === t.id).length;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPropertyTeamId(t.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                    propertyTeamId === t.id
                      ? "border-cloudera-orange bg-cloudera-orange-soft text-cloudera-navy"
                      : "border-cloudera-border bg-white text-cloudera-navy hover:border-cloudera-blue"
                  }`}
                >
                  {t.name} ({n})
                </button>
              );
            })}
          </div>
          <ul className="mt-4 max-h-[32rem] space-y-2 overflow-y-auto text-sm">
            {visibleOwnerships.length === 0 && (
              <p className="font-medium text-cloudera-gray">
                {game.ownerships.length === 0
                  ? "No properties purchased yet."
                  : "This team does not own any properties yet."}
              </p>
            )}
            {visibleOwnerships.map((o, i) => {
              const style = COLOR_GROUP_STYLES[o.location.colorGroup];
              return (
                <li
                  key={o.id}
                  className="flex items-center gap-3 rounded-xl border border-cloudera-border bg-white p-2"
                >
                  <PropertyColorBar group={o.location.colorGroup} />
                  <button
                    type="button"
                    onClick={() => setLightbox({ items: ownershipPhotos, index: i })}
                    className="shrink-0 overflow-hidden rounded-lg"
                    aria-label={`View the ${o.location.name} selfie larger`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={o.selfiePath}
                      alt=""
                      loading="lazy"
                      className="h-20 w-20 object-cover transition hover:scale-105"
                    />
                  </button>
                  <div className="min-w-0">
                    <p className="font-semibold text-cloudera-navy">{o.location.name}</p>
                    <p className="text-xs font-medium text-cloudera-gray">Owned by {o.team.name}</p>
                    <button
                      type="button"
                      onClick={() => setLightbox({ items: ownershipPhotos, index: i })}
                      className="text-xs font-semibold text-cloudera-orange-dark underline"
                    >
                      View selfie
                    </button>
                  </div>
                  <span className={`ml-auto rounded px-2 py-0.5 text-xs text-white ${style?.bg ?? "bg-zinc-500"}`}>
                    {style?.label ?? o.location.colorGroup}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="board-card rounded-2xl p-6">
          <h2 className="text-lg font-bold text-cloudera-navy">Recent activity</h2>
          <ul className="mt-4 max-h-96 space-y-2 overflow-y-auto text-sm">
            {game.visits.map((v) => (
              <li
                key={v.id}
                className="rounded-xl border border-cloudera-border bg-cloudera-muted/40 px-3 py-2"
              >
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-cloudera-navy">{v.team.name}</span> —{" "}
                    {v.visitType.toLowerCase().replace("_", " ")}{" "}
                    <span className="font-medium text-cloudera-orange-dark">{v.location.name}</span>
                    {v.amount > 0 && <span> (£{v.amount})</span>}
                    <span className="block text-xs font-medium text-cloudera-gray">
                      {new Date(v.createdAt).toLocaleString()}
                    </span>
                  </div>
                  {v.selfiePath && (
                    <button
                      type="button"
                      onClick={() =>
                        setLightbox({
                          items: [
                            {
                              src: v.selfiePath as string,
                              title: v.location.name,
                              subtitle: `${v.team.name} · ${v.visitType.toLowerCase()}${v.amount > 0 ? ` £${v.amount}` : ""} · ${new Date(v.createdAt).toLocaleString()}`,
                            },
                          ],
                          index: 0,
                        })
                      }
                      className="shrink-0 overflow-hidden rounded-lg"
                      aria-label={`View ${v.team.name}'s selfie at ${v.location.name}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={v.selfiePath} alt="" loading="lazy" className="h-12 w-12 object-cover" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <SelfieGallery teams={game.teams} />

      {lightbox && (
        <PhotoLightbox
          items={lightbox.items}
          index={lightbox.index}
          onIndex={(index) => setLightbox((prev) => (prev ? { ...prev, index } : prev))}
          onClose={() => setLightbox(null)}
        />
      )}
    </main>
  );
}
