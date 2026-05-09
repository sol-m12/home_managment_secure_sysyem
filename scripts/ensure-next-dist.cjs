const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

function isInOneDrive(p) {
  return /\\OneDrive\\|\/OneDrive\//i.test(p);
}

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function isSymlinkLike(p) {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

function main() {
  const cwd = process.cwd();
  if (process.platform !== "win32") return;
  if (!isInOneDrive(cwd)) return;

  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return;

  const linkPath = path.join(cwd, ".next-dist");
  const targetPath = path.join(localAppData, "HomeAuto", "next-dist");
  ensureDir(targetPath);

  // If link already exists and is a junction/symlink, leave it.
  if (fs.existsSync(linkPath) && isSymlinkLike(linkPath)) return;

  // If a real directory exists, leave it (don't risk EPERM by deleting).
  // User can delete it manually once; after that the junction will be created.
  if (fs.existsSync(linkPath) && fs.lstatSync(linkPath).isDirectory()) {
    console.warn(`[ensure-next-dist] '${linkPath}' exists as a real folder. Delete it once to enable junction.`);
    return;
  }

  // Create junction: mklink /J <link> <target>
  execSync(`cmd /c mklink /J "${linkPath}" "${targetPath}"`, { stdio: "ignore" });
}

main();

