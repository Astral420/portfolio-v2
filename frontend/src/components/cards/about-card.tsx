import { MapPin, Sparkles, Star } from "lucide-react";
import { SectionLabel, SubLabel } from "@/components/ui/section-label";
import { ASCII_ART } from "@/components/ui/ascii-art";

const FACTS = [
  "Backend-focused developer",
  "Into streetwear and fashion",
  "Tinkering Wizard",
  "Coffee Addict",
  "Night owl",
  "For the vibes :)",
  "Open for commissions and projects!"
];

export function AboutCard() {
  return (
    <div className="bento-card rise-in flex flex-col gap-2 flex-1 min-h-0" id="about">
      <SectionLabel icon={Sparkles}>About me</SectionLabel>

      <h1 className="about-name">
        Hi, I&apos;m <em>Rog</em>
      </h1>

      <div className="flex flex-col gap-1">
        <span className="about-line">Full-stack Developer</span>
        <span className="about-line">
          currently working on extending MT7902 chipset to{" "}
          <a href="https://github.com/Astral420/AirportMtkWlan/tree/main">AirportMtkWlan</a>.
        </span>
        <span className="about-city">
          <MapPin aria-hidden="true" />
          Malolos, Bulacan
        </span>
      </div>

      <div className="flex flex-col gap-1.5 mt-1">
        <SubLabel icon={Star}>Facts</SubLabel>
        <ul className="facts-list">
          {FACTS.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      </div>

      <pre className="ascii-art mt-auto pt-1" aria-hidden="true">
        {ASCII_ART}
      </pre>
    </div>
  );
}
