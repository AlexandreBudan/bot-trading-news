import { INSTRUMENTS } from "../../config/instruments.js";

const DISCORD_MAX_CHOICES = 25;

export function instrumentChoices(): { name: string; value: string }[] {
  return INSTRUMENTS.slice(0, DISCORD_MAX_CHOICES).map((instrument) => ({
    name: `${instrument.id} — ${instrument.label}`,
    value: instrument.id,
  }));
}
