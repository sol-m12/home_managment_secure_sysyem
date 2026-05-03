export type DeviceCommandKey =
  | "LIGHT_1"
  | "LIGHT_2"
  | "LIGHT_3"
  | "LIGHT_ALL"
  | "DOOR"
  | "WINDOW"
  | "FAN";

export type ParsedNaturalCommand =
  | {
      ok: true;
      commands: Array<{ commandKey: DeviceCommandKey; action: string }>;
    }
  | { ok: false; error: string };

function normalize(raw: string) {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

function mapLightDigit(token: string): 1 | 2 | 3 | null {
  const t = token.toLowerCase();
  if (t === "1" || t === "one") return 1;
  if (t === "2" || t === "two") return 2;
  if (t === "3" || t === "three") return 3;
  return null;
}

function lightKeyFromDigit(d: 1 | 2 | 3): DeviceCommandKey {
  if (d === 1) return "LIGHT_1";
  if (d === 2) return "LIGHT_2";
  return "LIGHT_3";
}

function dedupe(
  commands: Array<{ commandKey: DeviceCommandKey; action: string }>
): Array<{ commandKey: DeviceCommandKey; action: string }> {
  const map = new Map<DeviceCommandKey, string>();
  for (const item of commands) {
    map.set(item.commandKey, item.action);
  }
  return [...map.entries()].map(([commandKey, action]) => ({ commandKey, action }));
}

function parseSingleSegment(text: string): ParsedNaturalCommand {
  if (!text) return { ok: false, error: "Empty command." };

  // --- Master compound phrases ---
  if (
    /\b(all off|turn off everything|everything off|shut everything down|turn everything off)\b/.test(
      text
    )
  ) {
    return {
      ok: true,
      commands: [
        { commandKey: "LIGHT_ALL", action: "OFF" },
        { commandKey: "FAN", action: "OFF" },
        { commandKey: "DOOR", action: "CLOSE" },
        { commandKey: "WINDOW", action: "CLOSE" },
      ],
    };
  }

  if (
    /\b(all on|master on)\b/.test(text) ||
    /\b(turn on all lights|all lights on)\b/.test(text)
  ) {
    return {
      ok: true,
      commands: [
        { commandKey: "LIGHT_ALL", action: "ON" },
        { commandKey: "FAN", action: "ON" },
      ],
    };
  }

  if (/\b(turn off all lights|all lights off)\b/.test(text)) {
    return { ok: true, commands: [{ commandKey: "LIGHT_ALL", action: "OFF" }] };
  }

  const commands: Array<{ commandKey: DeviceCommandKey; action: string }> = [];

  // Fan
  if (/\b(turn on fan|fan on|switch on fan)\b/.test(text)) {
    commands.push({ commandKey: "FAN", action: "ON" });
  }
  if (/\b(turn off fan|fan off|switch off fan)\b/.test(text)) {
    commands.push({ commandKey: "FAN", action: "OFF" });
  }

  // Door
  if (/\b(open (the )?door|door open)\b/.test(text)) {
    commands.push({ commandKey: "DOOR", action: "OPEN" });
  }
  if (/\b(close (the )?door|door close|shut (the )?door)\b/.test(text)) {
    commands.push({ commandKey: "DOOR", action: "CLOSE" });
  }

  // Window
  if (/\b(open (the )?window|window open)\b/.test(text)) {
    commands.push({ commandKey: "WINDOW", action: "OPEN" });
  }
  if (/\b(close (the )?window|window close)\b/.test(text)) {
    commands.push({ commandKey: "WINDOW", action: "CLOSE" });
  }

  // Lights (single segment)
  const turnLight = text.match(
    /\b(?:turn|switch)\s+(on|off)\s+(?:the\s+)?(?:light\s*)?(1|2|3|one|two|three)\b/
  );
  if (turnLight) {
    const digit = mapLightDigit(turnLight[2]);
    if (digit) {
      commands.push({
        commandKey: lightKeyFromDigit(digit),
        action: turnLight[1].toUpperCase() === "ON" ? "ON" : "OFF",
      });
    }
  }

  const lightFirst = text.match(/\b(?:light\s*)(1|2|3|one|two|three)\s+(on|off)\b/);
  if (lightFirst) {
    const digit = mapLightDigit(lightFirst[1]);
    if (digit) {
      commands.push({
        commandKey: lightKeyFromDigit(digit),
        action: lightFirst[2].toUpperCase() === "ON" ? "ON" : "OFF",
      });
    }
  }

  const digitFirst = text.match(/\b(1|2|3|one|two|three)\s+(?:light|lights)\s+(on|off)\b/);
  if (digitFirst) {
    const digit = mapLightDigit(digitFirst[1]);
    if (digit) {
      commands.push({
        commandKey: lightKeyFromDigit(digit),
        action: digitFirst[2].toUpperCase() === "ON" ? "ON" : "OFF",
      });
    }
  }

  if (!commands.length) {
    return {
      ok: false,
      error:
        'Command not recognized. Try: "Turn on light 1", "Door open", "Fan off", "Turn on all lights".',
    };
  }

  return { ok: true, commands: dedupe(commands) };
}

/**
 * Parses voice/text commands into MQTT-backed command keys used by the Socket.IO bridge.
 * Supports compound phrases joined with "and" or commas.
 */
export function parseNaturalLanguage(raw: string): ParsedNaturalCommand {
  const text = normalize(raw);
  if (!text) return { ok: false, error: "Empty command." };

  const segments = text
    .split(/\band\b|,/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  if (segments.length <= 1) {
    return parseSingleSegment(text);
  }

  const merged: Array<{ commandKey: DeviceCommandKey; action: string }> = [];
  for (const segment of segments) {
    const parsed = parseSingleSegment(segment);
    if (!parsed.ok) return parsed;
    merged.push(...parsed.commands);
  }

  return { ok: true, commands: dedupe(merged) };
}
