import React, { useState, useEffect } from 'react';
import { CampaignWizard } from './CampaignWizard';
import type { CampaignWizardProps } from './types';

export const CampaignWizardModal: React.FC<CampaignWizardProps> = (props) => {
  const [isOpen, setIsOpen] = useState<boolean>(props.isOpen ?? (props.mode === 'create'));

  const handleDismiss = () => {
    if (props.onClose) {
      props.onClose();
    }
    if (props.mode === 'create') {
      if (typeof window !== 'undefined') {
        window.location.href = '/dashboard';
      }
      return;
    }
    setIsOpen(false);
  };

  useEffect(() => {
    const handleOpen = () => setIsOpen(true);
    const handleClose = () => {
      if (props.mode === 'create') {
        if (typeof window !== 'undefined') {
          window.location.href = '/dashboard';
        }
        return;
      }
      setIsOpen(false);
    };

    window.addEventListener('open-campaign-wizard', handleOpen);
    window.addEventListener('open-campaign-settings', handleOpen);
    window.addEventListener('close-campaign-wizard', handleClose);

    return () => {
      window.removeEventListener('open-campaign-wizard', handleOpen);
      window.removeEventListener('open-campaign-settings', handleOpen);
      window.removeEventListener('close-campaign-wizard', handleClose);
    };
  }, [props.mode]);

  if (!isOpen) {
    if (props.mode === 'create' && typeof window !== 'undefined') {
      window.location.href = '/dashboard';
    }
    return null;
  }

  return (
    <CampaignWizard
      {...props}
      isOpen={isOpen}
      onClose={handleDismiss}
    />
  );
};

export default CampaignWizardModal;
