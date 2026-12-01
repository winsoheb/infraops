import { AssetInventoryView } from "@/components/assets/AssetInventoryView";

export default function ProxmoxPage() {
  return (
    <AssetInventoryView
      assetType="PROXMOX_VM"
      title="Proxmox Virtualization"
      description="Proxmox VE virtual machines, cluster nodes, and resource group tracking."
    />
  );
}
