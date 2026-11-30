import { ShieldCheck, BadgePercent, Users, CheckCircle2 } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface TrustSafetySectionProps {
  className?: string;
}

export function TrustSafetySection({ className }: TrustSafetySectionProps) {
  const pillars = [
    {
      icon: ShieldCheck,
      title: '100% In-Person Verified',
      description:
        'Every listed PG and hostel is physically inspected by our Gangtok campus team for safety, geysers, and hygiene.',
      badgeColor: 'bg-[#DCFCE7] text-[#16A34A]',
    },
    {
      icon: BadgePercent,
      title: 'Zero Brokerage Guarantee',
      description:
        'Connect directly with genuine property owners with no hidden commissions, extra middleman fees, or false prices.',
      badgeColor: 'bg-[#F3F0FF] text-[#7C3AED]',
    },
    {
      icon: Users,
      title: 'Student-First Community',
      description:
        'Accommodations close to ICFAI Sikkim, SMU, and Sikkim University with study rules, Wi-Fi, and nutritious meal options.',
      badgeColor: 'bg-[#E0F2FE] text-[#0284C7]',
    },
  ];

  return (
    <section
      id="trust-and-safety"
      aria-labelledby="trust-heading"
      className={cn('py-14 bg-[#FAF9F6] border-b border-[#F1F5F9]', className)}
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F3F0FF] px-3.5 py-1 text-xs font-bold text-[#7C3AED] mb-3">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>The DormioStay Promise</span>
          </div>
          <h2
            id="trust-heading"
            className="text-2xl sm:text-3xl font-extrabold text-[#111827] tracking-tight"
          >
            Peace of mind for students and parents
          </h2>
          <p className="mt-2 text-sm sm:text-base text-[#64748B]">
            Moving to Sikkim for college? We make sure your accommodation is safe, comfortable, and
            verified.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {pillars.map((pillar, idx) => {
            const Icon = pillar.icon;
            return (
              <div
                key={idx}
                className="flex flex-col items-center text-center p-6 sm:p-8 rounded-2xl bg-white border border-[#E2E8F0] shadow-xs"
              >
                <div
                  className={cn(
                    'flex h-14 w-14 items-center justify-center rounded-2xl mb-4',
                    pillar.badgeColor,
                  )}
                >
                  <Icon className="h-7 w-7" aria-hidden="true" />
                </div>
                <h3 className="text-lg font-bold text-[#111827] mb-2">{pillar.title}</h3>
                <p className="text-sm text-[#64748B] leading-relaxed">{pillar.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
