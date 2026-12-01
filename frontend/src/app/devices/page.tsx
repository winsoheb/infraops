import { AssetInventoryView } from "@/components/assets/AssetInventoryView";

export default function DevicesPage() {
  return (
    <AssetInventoryView
      assetType="DESKTOP"
      title="Desktops & Laptops"
      description="Workstation endpoints, office locations, and asset group assignments."
    />
  );
}
