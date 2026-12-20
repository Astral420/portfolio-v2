import { MapPin, Sparkles, Star } from "lucide-react";
import Link from "next/link";
import { SectionLabel, SubLabel } from "@/components/section-label";
import { ASCII_ART } from "@/components/ascii-art";

const FACTS = [
  "Backend-focused developer",
  "Into streetwear and fashion",
  "Tinkering Wizard",
  "Coffee Addict",
  "Wannabe barista",
  "DIY everything, including this site",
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
          currently working on <Link href="/projects/cardflow">CardFlow</Link>.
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
