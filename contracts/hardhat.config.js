require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");
module.exports = {
  solidity: { version: "0.8.24", settings: { optimizer: { enabled: true, runs: 200 } } },
  networks: {
    // HH_FORK=1 npx hardhat node --port 8599 → a local copy of Ink mainnet (chain 57073) for end-to-end tests
    hardhat: process.env.HH_FORK ? { chainId: 57073, hardfork: "cancun", forking: { url: process.env.RPC_URL || "https://rpc-gel.inkonchain.com" } } : {},
    ink: { url: process.env.RPC_URL || "https://rpc-gel.inkonchain.com", chainId: 57073,
      accounts: process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : [] },
  },
};
