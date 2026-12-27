"use client";
import React, { useRef } from "react";
import { CULTURE_EMOJI } from "@/lib/culture";
import CultureBlock from "./CultureBlock";
import { useCompanion } from "@/lib/store";
import { Chip } from "./ui/Chip";
import { savedLabelOf, useCultureByIsle } from "./trackerShared";


/** The 🏛 Culture tab. */
export function CultureTab({ active }: { active: boolean }) {
  const {
    data,
    game,
    sync,
  } = useCompanion();
  // What each island's zoo / museum / botanical garden holds (build 91). The
  // panel itself is inside the island fold and then inside the building fold,
  // so the answer to "what's on what island" needed to live outside both.
  const cultureByIsle = useCultureByIsle();
  // Where each island's card sits on the 🏛 tab, for the jump chips up top.
  const cultRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const savedLabel = savedLabelOf(sync);
  if (!active) return null;

  return (
    <>
      {/* Build 101: the zoo/museum/garden panels, out from under the island
          fold. One island heading, buildings already open, sets one tap away —
          versus the three folds deep they sat on the Islands tab. Tracking is
          still per (island, building): that's what the game pays bonuses on. */}
      {(
      <div className="card">
        <div className="hd">
          <h2>🏛 Culture Collections</h2>
          <span className="muted text-[12px]!">{savedLabel}</span>
        </div>
        <div className="bd doc">
          {cultureByIsle.size === 0 ? (
            <div className="empty">
              Nothing to curate yet — on the 🏝 Islands tab, tick a Zoo, Museum
              or Botanical Garden on an island and its collections appear here.
            </div>
          ) : (
            <>
              {cultureByIsle.size > 1 && (
                <p className="fleetsum cujumps">
                  {[...cultureByIsle].map(([isle, at]) => (
                    <Chip
                      key={isle}
                      className="cujump"
                      title={`Jump to ${isle}'s collections`}
                      onClick={() =>
                        cultRefs.current[isle]?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        })
                      }
                    >
                      <b>{isle}</b>
                      {at.map((a) => (
                        <span key={a.b.id}>
                          {CULTURE_EMOJI[a.b.id] || "🏛"} {a.have}/{a.total}
                          {a.nearly > 0 && <em className="cuflag">⚑{a.nearly}</em>}
                        </span>
                      ))}
                    </Chip>
                  ))}
                </p>
              )}
              {[...cultureByIsle.keys()].map((isle) => (
                <div
                  key={isle}
                  className="cuisle"
                  ref={(el) => {
                    cultRefs.current[isle] = el;
                  }}
                >
                  <h3 className="cuislehd">🏝 {isle}</h3>
                  <CultureBlock
                    island={isle}
                    items={(data.islandChecks || {})[isle] || []}
                    game={game}
                    flat
                  />
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      )}
    </>
  );
}
