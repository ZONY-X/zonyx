import { MainLayout } from "@/components/layout/MainLayout";
import { Seo } from "@/components/seo/Seo";
import { RentalAgreementDocument } from "@/components/legal/RentalAgreementDocument";
import { RENTAL_AGREEMENT_V1_8, RENTAL_AGREEMENT_VERSION } from "@/lib/rentalAgreementV1_8";
export default function RentalAgreementPolicy() {
 return <MainLayout variant="app"><Seo title="ZONYX Trip Rental Agreement" description="Review the ZONYX Trip Rental Agreement." path="/rental-agreement"/><main className="min-h-screen pb-20 pt-24"><div className="container max-w-4xl"><header className="mb-12 text-center"><h1 className="mb-4 font-display text-4xl font-bold tracking-wide md:text-5xl lg:text-6xl">ZONYX TRIP RENTAL AGREEMENT</h1><p className="mb-4 font-display text-sm font-semibold tracking-[0.2em] text-primary">Version {RENTAL_AGREEMENT_VERSION}</p><div className="space-y-1 font-display text-xs tracking-wide text-muted-foreground md:text-sm"><p>Effective Date: November 30, 2026</p></div></header><article className="glass space-y-6 rounded-lg p-6 text-sm leading-relaxed text-foreground/90 md:p-10 md:text-base"><RentalAgreementDocument text={RENTAL_AGREEMENT_V1_8} showTitle={false}/></article></div></main></MainLayout>;
}
