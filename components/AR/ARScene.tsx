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
      console.log('AR Tracking Normal ✅');
    }
  };

  return (
    <ViroARScene onTrackingUpdated={onTrackingUpdated}>
      {/* RENDER ALL BILLBOARDS */}
      {Object.keys(campaignMap).map((targetKey) => {
        const campaign = campaignMap[targetKey];
        const isCloudAnchor = !!campaign.cloud_anchor_id;

        if (isCloudAnchor) {
          // PRIMARY: Modern Cloud Anchor Resolution (ReactVision 2.54.0)
          return (
            // @ts-ignore - Internal ReactVision API for resolveCloudAnchor
            <props.sceneNavigator.resolveCloudAnchor 
              key={campaign.cloud_anchor_id}
              anchorId={campaign.cloud_anchor_id}
              onAnchorResolved={() => {
                 console.log(`Cloud Anchor Resolved: ${campaign.cloud_anchor_id}`);
                 onTargetFound(campaign.billboard_id);
              }}
            >
              <ViroNode 
                position={[0, 0, 0]} 
                scale={[campaign.physical_width || 1, campaign.physical_width || 1, 1]}
              >
                <AROverlay
                  billboardId={campaign.billboard_id}
                  campaignId={campaign.id}
                  businessName={campaign.business_name}
                  offerText={campaign.title}
                  glbUrl={campaign.glb_asset_url}
                  onPress={() => onTargetFound(campaign.billboard_id)}
                />
              </ViroNode>
            </props.sceneNavigator.resolveCloudAnchor>
          );
        } else {
          // FALLBACK: Legacy Image Marker Tracking
          return (
            <ViroARImageMarker
              key={targetKey}
              target={targetKey}
              onAnchorFound={() => onTargetFound(campaign.billboard_id)}
            >
              <ViroNode 
                position={[0, 0, 0]} 
                scale={[campaign.physical_width || 1, campaign.physical_width || 1, 1]}
              >
                <AROverlay
                  billboardId={campaign.billboard_id}
                  campaignId={campaign.id}
                  businessName={campaign.business_name}
                  offerText={campaign.title}
                  glbUrl={campaign.glb_asset_url}
                  onPress={() => onTargetFound(campaign.billboard_id)}
                />
              </ViroNode>
            </ViroARImageMarker>
          );
        }
      })}
    </ViroARScene>
  );
};

export default ARScene;
