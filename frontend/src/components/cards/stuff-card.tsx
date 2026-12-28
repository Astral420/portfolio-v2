import { Cpu, HardDrive, Laptop, Wrench, type LucideIcon } from "lucide-react";
import { SectionLabel, SubLabel } from "@/components/ui/section-label";
import { TechIcon } from "@/components/ui/tech-icon";
import { HoverCard, SpecsHoverContent } from "@/components/ui/hover-card";
import {
  HARDWARE_ITEMS,
  SOFTWARE_ITEMS,
  STUFF_TECHSTACK,
  type SetupItem,
} from "@/lib/data/about";

const GROUPS: { title: string; icon: LucideIcon; items: SetupItem[] }[] = [
  { title: "Techstack", icon: Cpu, items: STUFF_TECHSTACK },
  { title: "Hardware", icon: Laptop, items: HARDWARE_ITEMS },
  { title: "Software", icon: HardDrive, items: SOFTWARE_ITEMS },
];

export function StuffCard() {
  return (
    <div className="bento-card stuff-card rise-in flex flex-col gap-2 shrink-0" id="stuff-i-use">
      <SectionLabel icon={Wrench}>Stuff I use</SectionLabel>

      {GROUPS.map((group) => (
        <div key={group.title} className="flex flex-col gap-1.5">
          <SubLabel icon={group.icon}>{group.title}</SubLabel>
          <div className="stuff-grid">
            {group.items.map((item) => {
              const row = (
                <span className="stuff-item">
                  <TechIcon iconKey={item.iconKey} size={14} />
                  <span className={item.specs ? "stuff-item-interactive" : undefined}>
                    {item.label}
                  </span>
                </span>
              );

              if (item.specs && item.specs.length > 0) {
                return (
                  <HoverCard
                    key={item.label}
                    align="start"
                    trigger={row}
                    content={
                      <SpecsHoverContent
                        title={item.specsTitle ?? item.label}
                        specs={item.specs}

                      />
                    }
                  />
                );
              }

              return <span key={item.label} className="min-w-0">{row}</span>;
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
