import React from 'react';
import { ArrowLeft } from "@/components/icons";
import { Button } from '@/components/ui/button';
import BranchBadge from '@/components/common/BranchBadge';
import { BrandLogo } from '@/components/brand/Wordmark';

interface LoginHeaderProps {
  title: string;
  subtitle?: string;
  showLogo?: boolean;
  showBackButton?: boolean;
  onBack?: () => void;
  userInitials?: string;
  userRole?: string;
}

export const LoginHeader: React.FC<LoginHeaderProps> = ({
  title,
  subtitle,
  showLogo = false,
  showBackButton = false,
  onBack,
  userInitials,
  userRole
}) => {
  return (
    <div className="space-y-4">
      {showBackButton && onBack && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onBack}
          className="-ml-3 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft />
          Back
        </Button>
      )}

      {showLogo && (
        <BrandLogo className="h-14 w-14" />
      )}

      {userInitials && userRole && (
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-highlight text-lg font-semibold text-highlight-foreground">
          {userInitials}
        </span>
      )}

      <BranchBadge />

      <div>
        <h1 className="text-title text-foreground">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
    </div>
  );
};
