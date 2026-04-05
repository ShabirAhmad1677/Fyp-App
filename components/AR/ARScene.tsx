import React from 'react';
import { StyleSheet } from 'react-native';
import {
  ViroARScene,
  ViroTrackingStateConstants,
  ViroARImageMarker,
  ViroNode,
} from '@reactvision/react-viro';
import AROverlay from './AROverlay';

interface ARSceneProps {
  onTargetFound: (billboardId: string) => void;
  campaignMap: Record<string, any>;
}

const ARScene = (props: any) => {
  const { onTargetFound, campaignMap } = props.sceneNavigator.viroAppProps;

  const onTrackingUpdated = (state: any, reason: any) => {
    if (state === ViroTrackingStateConstants.TRACKING_NORMAL) {
      console.log('AR Tracking Normal');
    }
  };

  return (
    <ViroARScene onTrackingUpdated={onTrackingUpdated}>
      {Object.keys(campaignMap).map((targetName) => {
        const campaign = campaignMap[targetName];
        return (
          <ViroARImageMarker
            key={targetName}
            target={targetName}
            onAnchorFound={() => onTargetFound(campaign.billboard_id)}
          >
            {/* Senior Fix: Scale the node based on real-world meters from DB */}
            <ViroNode 
              position={[0, 0, 0]} 
              scale={[campaign.physical_width || 1, campaign.physical_width || 1, 1]}
            >
              <AROverlay
                businessName={campaign.business_name}
                offerText={campaign.title}
                onPress={() => onTargetFound(campaign.billboard_id)}
              />
            </ViroNode>
          </ViroARImageMarker>
        );
      })}
    </ViroARScene>
  );
};

export default ARScene;
