import { AssetInventoryView } from "@/components/assets/AssetInventoryView";

export default function CloudPage() {
  return (
    <AssetInventoryView
      assetType="CLOUD_INSTANCE"
      title="Cloud Inventory"
      description="Multi-cloud instances, regions, public/private IPs, and asset group memberships."
    />
  );
}
