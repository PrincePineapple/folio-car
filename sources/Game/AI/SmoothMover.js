import { Events } from '../Events.js'
import { Game } from '../Game.js'
import gsap from 'gsap'
import * as THREE from 'three/webgpu'

export class SmoothMover
{
    constructor()
    {
        this.game = Game.getInstance()
        this.events = new Events()
        
        this.activeAnimations = new Map()
        this.animationQueue = []
        this.isPaused = false
        
        this.defaultDuration = 1
        this.defaultEase = 'power2.inOut'
        
        this.tickerBinding = null
    }

    moveTo(target, destination, options = {})
    {
        return new Promise((resolve, reject) =>
        {
            if(!target)
            {
                reject(new Error('SmoothMover: No target provided'))
                return
            }
            
            const animationId = 'move_' + Date.now() + '_' + Math.random()
            
            const duration = options.duration ?? this.defaultDuration
            const ease = options.ease ?? this.defaultEase
            const delay = options.delay ?? 0
            
            const startPosition = target.position.clone()
            const targetPosition = destination.clone ? destination.clone() : new THREE.Vector3(
                destination.x ?? startPosition.x,
                destination.y ?? startPosition.y,
                destination.z ?? startPosition.z
            )
            
            const animationData = {
                id: animationId,
                type: 'position',
                target: target,
                startPosition: startPosition,
                targetPosition: targetPosition,
                progress: 0,
                duration: duration,
                ease: ease,
                startTime: this.game.ticker.elapsed + delay,
                delay: delay,
                isActive: false,
                isComplete: false,
                onStart: options.onStart,
                onUpdate: options.onUpdate,
                onComplete: options.onComplete
            }
            
            this.activeAnimations.set(animationId, animationData)
            
            if(!this.tickerBinding)
            {
                this.tickerBinding = () => this.update()
                this.game.ticker.events.on('tick', this.tickerBinding, 5)
            }
            
            this.events.trigger('animationQueued', [ animationId, animationData ])
            
            if(delay <= 0)
            {
                animationData.isActive = true
                if(animationData.onStart)
                {
                    animationData.onStart(animationData)
                }
                this.events.trigger('animationStart', [ animationId, animationData ])
            }
            
            resolve(animationId)
        })
    }

    rotateTo(target, targetRotation, options = {})
    {
        return new Promise((resolve, reject) =>
        {
            if(!target)
            {
                reject(new Error('SmoothMover: No target provided'))
                return
            }
            
            const animationId = 'rotate_' + Date.now() + '_' + Math.random()
            
            const duration = options.duration ?? this.defaultDuration
            const ease = options.ease ?? this.defaultEase
            const delay = options.delay ?? 0
            
            const startRotation = target.rotationY ?? 0
            let finalTargetRotation = targetRotation
            
            if(options.smallestAngle !== false)
            {
                const twoPi = Math.PI * 2
                let delta = (finalTargetRotation - startRotation) % twoPi
                if(delta > Math.PI) delta -= twoPi
                if(delta < -Math.PI) delta += twoPi
                finalTargetRotation = startRotation + delta
            }
            
            const animationData = {
                id: animationId,
                type: 'rotation',
                target: target,
                startRotation: startRotation,
                targetRotation: finalTargetRotation,
                progress: 0,
                duration: duration,
                ease: ease,
                startTime: this.game.ticker.elapsed + delay,
                delay: delay,
                isActive: false,
                isComplete: false,
                onStart: options.onStart,
                onUpdate: options.onUpdate,
                onComplete: options.onComplete
            }
            
            this.activeAnimations.set(animationId, animationData)
            
            if(!this.tickerBinding)
            {
                this.tickerBinding = () => this.update()
                this.game.ticker.events.on('tick', this.tickerBinding, 5)
            }
            
            this.events.trigger('animationQueued', [ animationId, animationData ])
            
            if(delay <= 0)
            {
                animationData.isActive = true
                if(animationData.onStart)
                {
                    animationData.onStart(animationData)
                }
                this.events.trigger('animationStart', [ animationId, animationData ])
            }
            
            resolve(animationId)
        })
    }

    animateProperty(target, property, startValue, endValue, options = {})
    {
        return new Promise((resolve, reject) =>
        {
            if(!target || property === undefined)
            {
                reject(new Error('SmoothMover: Invalid target or property'))
                return
            }
            
            const animationId = 'prop_' + Date.now() + '_' + Math.random()
            
            const duration = options.duration ?? this.defaultDuration
            const ease = options.ease ?? this.defaultEase
            const delay = options.delay ?? 0
            
            const animationData = {
                id: animationId,
                type: 'property',
                target: target,
                property: property,
                startValue: startValue,
                endValue: endValue,
                progress: 0,
                duration: duration,
                ease: ease,
                startTime: this.game.ticker.elapsed + delay,
                delay: delay,
                isActive: false,
                isComplete: false,
                onStart: options.onStart,
                onUpdate: options.onUpdate,
                onComplete: options.onComplete
            }
            
            this.activeAnimations.set(animationId, animationData)
            
            if(!this.tickerBinding)
            {
                this.tickerBinding = () => this.update()
                this.game.ticker.events.on('tick', this.tickerBinding, 5)
            }
            
            this.events.trigger('animationQueued', [ animationId, animationData ])
            
            if(delay <= 0)
            {
                animationData.isActive = true
                if(animationData.onStart)
                {
                    animationData.onStart(animationData)
                }
                this.events.trigger('animationStart', [ animationId, animationData ])
            }
            
            resolve(animationId)
        })
    }

    update()
    {
        if(this.isPaused) return
        
        const currentTime = this.game.ticker.elapsed
        const completedIds = []
        
        for(const [id, animation] of this.activeAnimations)
        {
            if(animation.isComplete) continue
            
            if(!animation.isActive && currentTime >= animation.startTime)
            {
                animation.isActive = true
                if(animation.onStart)
                {
                    animation.onStart(animation)
                }
                this.events.trigger('animationStart', [ id, animation ])
            }
            
            if(!animation.isActive) continue
            
            const elapsed = currentTime - animation.startTime
            animation.progress = Math.min(1, elapsed / animation.duration)
            
            let easedProgress = animation.progress
            if(gsap.parseEase(animation.ease))
            {
                easedProgress = gsap.parseEase(animation.ease)(animation.progress)
            }
            
            this.applyAnimation(animation, easedProgress)
            
            if(animation.onUpdate)
            {
                animation.onUpdate(animation, animation.progress)
            }
            
            this.events.trigger('animationUpdate', [ id, animation, animation.progress ])
            
            if(animation.progress >= 1)
            {
                animation.isComplete = true
                completedIds.push(id)
                
                if(animation.onComplete)
                {
                    animation.onComplete(animation)
                }
                
                this.events.trigger('animationComplete', [ id, animation ])
            }
        }
        
        for(const id of completedIds)
        {
            this.activeAnimations.delete(id)
        }
        
        if(this.activeAnimations.size === 0 && this.tickerBinding)
        {
            this.game.ticker.events.off('tick', this.tickerBinding)
            this.tickerBinding = null
        }
    }

    applyAnimation(animation, progress)
    {
        const target = animation.target
        
        switch(animation.type)
        {
            case 'position':
                if(target.position)
                {
                    target.position.lerpVectors(
                        animation.startPosition,
                        animation.targetPosition,
                        progress
                    )
                }
                break
                
            case 'rotation':
                if(target.rotationY !== undefined)
                {
                    target.rotationY = animation.startRotation + 
                        (animation.targetRotation - animation.startRotation) * progress
                }
                break
                
            case 'property':
                target[animation.property] = animation.startValue + 
                    (animation.endValue - animation.startValue) * progress
                break
        }
    }

    stop(animationId)
    {
        if(!animationId)
        {
            this.stopAll()
            return
        }
        
        const animation = this.activeAnimations.get(animationId)
        if(!animation) return false
        
        this.activeAnimations.delete(animationId)
        
        this.events.trigger('animationStopped', [ animationId, animation ])
        
        return true
    }

    stopAll()
    {
        const count = this.activeAnimations.size
        
        this.activeAnimations.clear()
        
        if(this.tickerBinding)
        {
            this.game.ticker.events.off('tick', this.tickerBinding)
            this.tickerBinding = null
        }
        
        this.events.trigger('allAnimationsStopped', [ count ])
        
        return count
    }

    pause()
    {
        if(this.isPaused) return false
        
        this.isPaused = true
        this.events.trigger('paused', [])
        return true
    }

    resume()
    {
        if(!this.isPaused) return false
        
        this.isPaused = false
        this.events.trigger('resumed', [])
        return true
    }

    getAnimation(animationId)
    {
        return this.activeAnimations.get(animationId) || null
    }

    getActiveCount()
    {
        return this.activeAnimations.size
    }

    getStatus()
    {
        return {
            isPaused: this.isPaused,
            activeAnimations: this.activeAnimations.size,
            defaultDuration: this.defaultDuration,
            defaultEase: this.defaultEase,
            hasTickerBinding: !!this.tickerBinding
        }
    }
}
