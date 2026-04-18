import { Events } from '../Events.js'
import { Game } from '../Game.js'
import { SmoothMover } from './SmoothMover.js'
import gsap from 'gsap'
import * as THREE from 'three/webgpu'

export class CameraFollower
{
    static MODE_FREE = 'free'
    static MODE_FOLLOW = 'follow'
    static MODE_ORBIT = 'orbit'
    static MODE_CINEMATIC = 'cinematic'

    constructor()
    {
        this.game = Game.getInstance()
        this.events = new Events()
        
        this.smoothMover = new SmoothMover()
        
        this.mode = CameraFollower.MODE_FREE
        this.isActive = false
        this.isPaused = false
        
        this.followTarget = null
        
        this.offset = new THREE.Vector3(0, 10, 15)
        this.lookAtOffset = new THREE.Vector3(0, 2, 0)
        
        this.positionSmoothing = 0.95
        this.rotationSmoothing = 0.9
        
        this.smoothPosition = new THREE.Vector3()
        this.smoothLookAt = new THREE.Vector3()
        
        this.orbitRadius = 20
        this.orbitHeight = 10
        this.orbitSpeed = 0.5
        this.orbitAngle = 0
        
        this.cinematicKeyframes = []
        this.currentKeyframeIndex = -1
        this.cinematicProgress = 0
        
        this.originalCameraPosition = null
        this.originalViewState = null
        
        this.tickerBinding = null
    }

    enable()
    {
        if(this.isActive) return
        
        this.isActive = true
        
        this.originalCameraPosition = this.game.view.camera.position.clone()
        
        if(this.game.view.focusPoint)
        {
            this.smoothPosition.copy(this.game.view.camera.position)
            this.smoothLookAt.copy(this.game.view.focusPoint.position)
        }
        
        if(!this.tickerBinding)
        {
            this.tickerBinding = () => this.update()
            this.game.ticker.events.on('tick', this.tickerBinding, 4)
        }
        
        this.events.trigger('enabled', [])
    }

    disable()
    {
        if(!this.isActive) return
        
        this.isActive = false
        
        if(this.originalCameraPosition)
        {
            this.game.view.camera.position.copy(this.originalCameraPosition)
        }
        
        if(this.tickerBinding)
        {
            this.game.ticker.events.off('tick', this.tickerBinding)
            this.tickerBinding = null
        }
        
        this.events.trigger('disabled', [])
    }

    setMode(mode)
    {
        if(this.mode === mode) return
        
        const oldMode = this.mode
        this.mode = mode
        
        if(mode === CameraFollower.MODE_CINEMATIC)
        {
            this.currentKeyframeIndex = 0
            this.cinematicProgress = 0
        }
        
        this.events.trigger('modeChanged', [ mode, oldMode ])
    }

    setFollowTarget(target)
    {
        this.followTarget = target
        this.setMode(CameraFollower.MODE_FOLLOW)
        
        this.events.trigger('followTargetSet', [ target ])
    }

    setOffset(x, y, z)
    {
        this.offset.set(x, y, z)
        this.events.trigger('offsetChanged', [ this.offset ])
    }

    setLookAtOffset(x, y, z)
    {
        this.lookAtOffset.set(x, y, z)
    }

    setOrbitParams(radius, height, speed)
    {
        if(radius !== undefined) this.orbitRadius = radius
        if(height !== undefined) this.orbitHeight = height
        if(speed !== undefined) this.orbitSpeed = speed
        
        this.setMode(CameraFollower.MODE_ORBIT)
    }

    setCinematicPath(keyframes)
    {
        this.cinematicKeyframes = keyframes || []
        this.currentKeyframeIndex = 0
        this.cinematicProgress = 0
        
        this.setMode(CameraFollower.MODE_CINEMATIC)
        
        this.events.trigger('cinematicPathSet', [ keyframes ])
    }

    update()
    {
        if(!this.isActive || this.isPaused) return
        
        const delta = this.game.ticker.delta
        
        switch(this.mode)
        {
            case CameraFollower.MODE_FOLLOW:
                this.updateFollowMode(delta)
                break
                
            case CameraFollower.MODE_ORBIT:
                this.updateOrbitMode(delta)
                break
                
            case CameraFollower.MODE_CINEMATIC:
                this.updateCinematicMode(delta)
                break
        }
    }

    updateFollowMode(delta)
    {
        if(!this.followTarget) return
        
        const targetPos = this.followTarget.position
        const targetYaw = this.followTarget.rotationY || 0
        
        const rotatedOffset = this.offset.clone()
        rotatedOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), targetYaw)
        
        const desiredPosition = new THREE.Vector3(
            targetPos.x + rotatedOffset.x,
            targetPos.y + rotatedOffset.y,
            targetPos.z + rotatedOffset.z
        )
        
        const desiredLookAt = new THREE.Vector3(
            targetPos.x + this.lookAtOffset.x,
            targetPos.y + this.lookAtOffset.y,
            targetPos.z + this.lookAtOffset.z
        )
        
        const smoothingFactor = 1 - Math.pow(1 - this.positionSmoothing, delta * 60)
        this.smoothPosition.lerp(desiredPosition, 1 - smoothingFactor)
        this.smoothLookAt.lerp(desiredLookAt, 1 - smoothingFactor)
        
        this.game.view.camera.position.copy(this.smoothPosition)
        
        if(this.game.view.focusPoint)
        {
            this.game.view.focusPoint.position.copy(this.smoothLookAt)
        }
    }

    updateOrbitMode(delta)
    {
        const orbitCenter = this.followTarget ? 
            this.followTarget.position.clone() : 
            new THREE.Vector3(0, 4, 0)
        
        this.orbitAngle += this.orbitSpeed * delta
        
        const cameraPos = new THREE.Vector3(
            orbitCenter.x + Math.cos(this.orbitAngle) * this.orbitRadius,
            orbitCenter.y + this.orbitHeight,
            orbitCenter.z + Math.sin(this.orbitAngle) * this.orbitRadius
        )
        
        this.game.view.camera.position.copy(cameraPos)
        
        if(this.game.view.focusPoint)
        {
            this.game.view.focusPoint.position.copy(orbitCenter)
        }
    }

    updateCinematicMode(delta)
    {
        if(this.cinematicKeyframes.length < 2) return
        
        const currentFrame = this.cinematicKeyframes[this.currentKeyframeIndex]
        const nextFrameIndex = (this.currentKeyframeIndex + 1) % this.cinematicKeyframes.length
        const nextFrame = this.cinematicKeyframes[nextFrameIndex]
        
        if(!currentFrame || !nextFrame) return
        
        const frameDuration = currentFrame.duration || 3
        
        this.cinematicProgress += delta / frameDuration
        
        if(this.cinematicProgress >= 1)
        {
            this.currentKeyframeIndex = nextFrameIndex
            this.cinematicProgress = 0
            
            if(currentFrame.narration)
            {
                this.events.trigger('narration', [ currentFrame.narration, this.currentKeyframeIndex ])
            }
            
            this.events.trigger('keyframeReached', [ this.currentKeyframeIndex, currentFrame ])
        }
        
        const easedProgress = this.easeInOutCubic(this.cinematicProgress)
        
        const cameraPos = new THREE.Vector3()
        cameraPos.lerpVectors(
            currentFrame.position || new THREE.Vector3(),
            nextFrame.position || new THREE.Vector3(),
            easedProgress
        )
        
        const lookAtPos = new THREE.Vector3()
        lookAtPos.lerpVectors(
            currentFrame.lookAt || currentFrame.position || new THREE.Vector3(),
            nextFrame.lookAt || nextFrame.position || new THREE.Vector3(),
            easedProgress
        )
        
        this.game.view.camera.position.copy(cameraPos)
        
        if(this.game.view.focusPoint)
        {
            this.game.view.focusPoint.position.copy(lookAtPos)
        }
    }

    easeInOutCubic(t)
    {
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
    }

    moveToPosition(position, lookAt, options = {})
    {
        return new Promise((resolve, reject) =>
        {
            const duration = options.duration || 2
            const ease = options.ease || 'power2.inOut'
            
            const startPos = this.game.view.camera.position.clone()
            const targetPos = position.clone ? position.clone() : new THREE.Vector3(
                position.x, position.y, position.z
            )
            
            const startLookAt = this.game.view.focusPoint ? 
                this.game.view.focusPoint.position.clone() : 
                new THREE.Vector3()
            const targetLookAt = lookAt ? 
                (lookAt.clone ? lookAt.clone() : new THREE.Vector3(lookAt.x, lookAt.y, lookAt.z)) :
                startLookAt
            
            this.smoothMover.moveTo(
                { position: this.game.view.camera.position },
                targetPos,
                {
                    duration: duration,
                    ease: ease,
                    onComplete: () =>
                    {
                        if(lookAt && this.game.view.focusPoint)
                        {
                            this.game.view.focusPoint.position.copy(targetLookAt)
                        }
                        resolve()
                    }
                }
            )
        })
    }

    shake(intensity = 5, duration = 0.5)
    {
        const originalPos = this.game.view.camera.position.clone()
        
        let elapsed = 0
        const shakeInterval = setInterval(() =>
        {
            elapsed += 0.016
            
            if(elapsed >= duration)
            {
                clearInterval(shakeInterval)
                this.game.view.camera.position.copy(originalPos)
                return
            }
            
            const progress = elapsed / duration
            const currentIntensity = intensity * (1 - progress)
            
            this.game.view.camera.position.x = originalPos.x + (Math.random() - 0.5) * currentIntensity
            this.game.view.camera.position.y = originalPos.y + (Math.random() - 0.5) * currentIntensity
            this.game.view.camera.position.z = originalPos.z + (Math.random() - 0.5) * currentIntensity
            
        }, 16)
        
        this.events.trigger('shakeStart', [ intensity, duration ])
    }

    pause()
    {
        if(this.isPaused) return false
        this.isPaused = true
        this.smoothMover.pause()
        this.events.trigger('paused', [])
        return true
    }

    resume()
    {
        if(!this.isPaused) return false
        this.isPaused = false
        this.smoothMover.resume()
        this.events.trigger('resumed', [])
        return true
    }

    getStatus()
    {
        return {
            isActive: this.isActive,
            isPaused: this.isPaused,
            mode: this.mode,
            hasFollowTarget: !!this.followTarget,
            activeAnimations: this.smoothMover.getActiveCount(),
            cinematicKeyframeCount: this.cinematicKeyframes.length,
            currentCinematicKeyframe: this.currentKeyframeIndex
        }
    }
}
