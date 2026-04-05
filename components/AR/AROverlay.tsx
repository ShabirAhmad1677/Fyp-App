import React from 'react';
import { StyleSheet } from 'react-native';
import {
  ViroFlexView,
  ViroText,
  ViroImage,
  ViroNode,
  ViroAnimations,
} from '@reactvision/react-viro';

interface AROverlayProps {
  businessName: string;
  offerText: string;
  onPress: () => void;
}

const AROverlay: React.FC<AROverlayProps> = ({ businessName, offerText, onPress }) => {
  const [animState, setAnimState] = React.useState<'showing' | 'floating' | 'flying'>('showing');

  return (
    <ViroNode
      position={[0, 0, 0]}
      rotation={[-90, 0, 0]}
      scale={[0.1, 0.1, 0.1]}
      opacity={0}
      animation={{ 
        name: animState === 'showing' ? 'showOverlay' : animState === 'floating' ? 'floatOverlay' : 'flyToWallet', 
        run: true,
        loop: animState === 'floating',
        onFinish: () => {
          if (animState === 'showing') setAnimState('floating');
        }
      }}
    >
      <ViroFlexView
        style={styles.card}
        width={3}
        height={1.8}
        position={[0, 0, 0.2]} // Pop out slightly from the board
        onClick={() => {
          setAnimState('flying');
          setTimeout(onPress, 800);
        }}
      >
        <ViroFlexView style={styles.badge} width={1} height={0.3} position={[0.9, 0.6, 0.01]}>
          <ViroText text="🔥 POPULAR" style={styles.badgeText} />
        </ViroFlexView>

        <ViroText
          text={businessName}
          style={styles.businessName}
          width={2.8}
          height={0.4}
        />
        <ViroText
          text={offerText}
          style={styles.offerText}
          width={2.8}
          height={0.8}
        />
        <ViroFlexView style={styles.rewardContainer} width={2.8} height={0.3}>
          <ViroText
            text="Tap to Claim Reward"
            style={styles.tapHint}
          />
        </ViroFlexView>
      </ViroFlexView>
    </ViroNode>
  );
};

ViroAnimations.registerAnimations({
  showOverlay: {
    properties: {
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      opacity: 1,
      positionZ: 0.5,
    },
    easing: 'Bounce',
    duration: 600,
  },
  floatOverlay: {
    properties: {
      positionZ: 0.6,
    },
    easing: 'EaseInEaseOut',
    duration: 1200,
  },
  flyToWallet: {
    properties: {
      scaleX: 0,
      scaleY: 0,
      scaleZ: 0,
      opacity: 0,
      positionY: 2,
      positionX: 1,
    },
    easing: 'EaseIn',
    duration: 800,
  },
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(0,0,0,0.8)', // Glassmorphism dark
    flexDirection: 'column',
    padding: 0.2,
    borderRadius: 0.15,
    borderWidth: 0.02,
    borderColor: '#FFFFFF33',
  },
  badge: {
    backgroundColor: '#FF4444',
    borderRadius: 0.05,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 12,
    color: '#FFFFFF',
    fontWeight: '900',
    textAlign: 'center',
  },
  businessName: {
    fontFamily: 'Arial',
    fontSize: 26,
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  offerText: {
    fontFamily: 'Arial',
    fontSize: 20,
    color: '#FFFFFFBB',
  },
  rewardContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 0.1,
  },
  tapHint: {
    fontFamily: 'Arial',
    fontSize: 16,
    color: '#00C851', // Success green
    fontWeight: 'bold',
  },
});

export default AROverlay;
