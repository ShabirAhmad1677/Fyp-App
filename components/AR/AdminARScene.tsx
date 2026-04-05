import React, { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import {
  ViroARScene,
  ViroARPlaneSelector,
  ViroBox,
  ViroMaterials,
} from '@reactvision/react-viro';

interface AdminARSceneProps {
  sceneNavigator: {
    viroAppProps: {
      isHosting: boolean;
      onAnchorHosted: (anchorId: string) => void;
      setScanStatus: (status: 'idle' | 'scanning' | 'hosting' | 'success') => void;
    }
    hostCloudAnchor: (anchorId: string, ttl: number) => Promise<{ success: boolean; cloudAnchorId?: string; error?: string }>;
  }
}

const AdminARScene = (props: AdminARSceneProps) => {
  const { isHosting, onAnchorHosted, setScanStatus } = props.sceneNavigator.viroAppProps;
  // NEW: Ref to forward events to the PlaneSelector as requested
  const selectorRef = useRef<any>(null);

  const handlePlaneSelected = async (anchor: any) => {
    if (!isHosting) return;
    
    setScanStatus('hosting');
    try {
      // 365 days is the maximum Time-To-Live for a ReactVision Cloud Anchor
      // Use the anchorId from the plane detection as the spatial reference
      const result = await props.sceneNavigator.hostCloudAnchor(anchor.anchorId, 365);
      
      if (result.success && result.cloudAnchorId) {
        onAnchorHosted(result.cloudAnchorId);
      } else {
        console.error("Failed to host:", result.error);
        setScanStatus('idle'); // Revert on failure
      }
    } catch (error) {
      console.error("Hosting error:", error);
      setScanStatus('idle');
    }
  };

  return (
    <ViroARScene 
      // NEW: Specific Vertical Plane Detection for billboards
      anchorDetectionTypes={["PlanesVertical"]} 
      // NEW: Forward detection events to the PlaneSelector
      onAnchorFound={(a) => selectorRef.current?.handleAnchorFound(a)}
      onAnchorUpdated={(a) => selectorRef.current?.handleAnchorUpdated(a)}
      onAnchorRemoved={(a) => a && selectorRef.current?.handleAnchorRemoved(a)}
    >
      <ViroARPlaneSelector 
        ref={selectorRef}
        onPlaneSelected={handlePlaneSelected}
      >
        {/* A simple visual indicator so the Admin knows the wall is selected */}
        <ViroBox 
          scale={[0.5, 0.5, 0.05]} 
          materials={["green"]} 
        />
      </ViroARPlaneSelector>
    </ViroARScene>
  );
};

ViroMaterials.createMaterials({
  green: {
    diffuseColor: 'rgba(0, 200, 81, 0.5)', // Translucent success green
  },
});

export default AdminARScene;
