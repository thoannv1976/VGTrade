import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';

export const metadata: Metadata = { title: 'Buyer Center' };

export default function BuyerPage() {
  return (
    <ComingSoon
      title="Buyer Center"
      phase="Phase 5–6"
      description="International buyers and importers purchase retail or request wholesale quotations."
      items={[
        'Multi-seller cart & checkout',
        'Order tracking',
        'Request for Quotation',
        'Quotation comparison',
        'Messages with suppliers',
        'Reviews',
      ]}
    />
  );
}
