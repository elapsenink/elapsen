// Deploys ElapsenVault. Run by the operator with their own deployer key:
//   cd contracts && DEPLOYER_KEY=… TOKEN=0x2D270e6886d130D724215A266106e6832161EAEd OWNER=0x… npx hardhat run scripts/deploy.js --network ink
// TOKEN defaults to USDC on Ink. OWNER is who can withdraw (use a wallet you keep offline).
const { ethers } = require("hardhat");
async function main() {
  const token = process.env.TOKEN || "0x2D270e6886d130D724215A266106e6832161EAEd";
  const owner = process.env.OWNER;
  if (!ethers.isAddress(owner || "")) throw new Error("set OWNER to the address that may withdraw");
  const v = await (await ethers.getContractFactory("ElapsenVault")).deploy(token, owner);
  await v.waitForDeployment();
  const rc = await v.deploymentTransaction().wait();
  console.log(`ElapsenVault ${await v.getAddress()} · token ${token} · owner ${owner} · block ${rc.blockNumber}`);
  console.log(`node env: ELAPSEN_VAULT=${await v.getAddress()} ELAPSEN_VAULT_FROM=${rc.blockNumber}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
