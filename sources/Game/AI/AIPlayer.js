import { Player } from '../Player.js'
import { Game } from '../Game.js'
import { Events } from '../Events.js'
import { DrivingController } from './DrivingController.js'
import { PathFollower } from './PathFollower.js'
import { Path } from './Path.js'
import { clamp } from '../utilities/maths.js'
import * as THREE from 'three/webgpu'

export class AIPlayer extends Player
{
    constructor()
    {
        super()
        
        this.isAI = true
        this.events = new Events()
        
        this.isActive = false
        this.isPaused = false
        
        this.drivingController = new DrivingController({
            maxSpeed: 0.7,
            speedKp: 0.6,
            speedKi: 0.02,
            speedKd: 0.05,
            steeringKp: 2.0,
            steeringKi: 0.01,
            steeringKd: 0.02
        })
        
        this.pathFollower = new PathFollower({
            lookaheadDistance: 15,
            arrivalThreshold: 4
        })
        
        this.currentPath = null
        this.pathMode = Path.MODE_ONCE
        
        this.setupPathFollowerEvents()
        this.setupDrivingControllerEvents()
    }

    setupPathFollowerEvents()
    {
        this.pathFollower.events.on('pathSet', (path, startIndex) =>
        {
            this.events.trigger('pathSet', [ path, startIndex ])
        })

        this.pathFollower.events.on('start', (startIndex) =>
        {
            this.events.trigger('pathStart', [ startIndex ])
        })

        this.pathFollower.events.on('pointReached', (point, index) =>
        {
            this.events.trigger('pointReached', [ point, index ])
        })

        this.pathFollower.events.on('pathComplete', (lastPoint) =>
        {
            this.events.trigger('pathComplete', [ lastPoint ])
        })

        this.pathFollower.events.on('waitStart', (point, duration) =>
        {
            this.events.trigger('waitStart', [ point, duration ])
        })

        this.pathFollower.events.on('stop', () =>
        {
            this.events.trigger('pathStop', [])
        })
    }

    setupDrivingControllerEvents()
    {
        this.drivingController.events.on('stateChange', (newState, oldState) =>
        {
            this.events.trigger('drivingStateChange', [ newState, oldState ])
        })
    }

    activate()
    {
        if(this.isActive) return
        
        this.isActive = true
        this.isPaused = false
        this.drivingController.reset()
        
        this.events.trigger('activated', [])
    }

    deactivate()
    {
        if(!this.isActive) return
        
        this.isActive = false
        this.isPaused = false
        
        this.accelerating = 0
        this.steering = 0
        this.boosting = 0
        this.braking = 0
        
        this.drivingController.reset()
        
        this.events.trigger('deactivated', [])
    }

    pause()
    {
        if(!this.isActive || this.isPaused) return false
        
        this.isPaused = true
        this.pathFollower.pause()
        
        this.accelerating = 0
        this.steering = 0
        this.boosting = 0
        this.braking = 0
        
        this.events.trigger('paused', [])
        return true
    }

    resume()
    {
        if(!this.isActive || !this.isPaused) return false
        
        this.isPaused = false
        this.pathFollower.resume()
        
        this.drivingController.reset()
        
        this.events.trigger('resumed', [])
        return true
    }

    setPath(pathData, startIndex = 0)
    {
        const path = new Path({
            name: pathData.name || 'ai_path',
            mode: pathData.mode || Path.MODE_ONCE,
            defaultSpeed: pathData.defaultSpeed || 0.7,
            loopDelay: pathData.loopDelay || 0,
            points: pathData.points
        })
        
        this.currentPath = path
        this.pathMode = path.mode
        
        this.pathFollower.setPath(path, startIndex)
        
        this.events.trigger('pathConfigured', [ path ])
        
        return path
    }

    startPath(startIndex = null)
    {
        if(!this.currentPath)
        {
            console.warn('AIPlayer: No path configured')
            return false
        }
        
        this.activate()
        this.pathFollower.start(startIndex)
        
        this.events.trigger('pathStarted', [ this.currentPath ])
        
        return true
    }

    stopPath()
    {
        this.pathFollower.stop()
        this.deactivate()
        
        this.events.trigger('pathStopped', [])
    }

    updatePrePhysics()
    {
        if(!this.isActive || this.isPaused)
        {
            this.accelerating = 0
            this.steering = 0
            this.boosting = 0
            this.braking = 0
            return
        }
        
        if(this.state !== Player.STATE_DEFAULT)
        {
            this.accelerating = 0
            this.steering = 0
            this.boosting = 0
            this.braking = 0
            return
        }
        
        const currentPosition2 = new THREE.Vector2(this.position.x, this.position.z)
        const currentYaw = this.rotationY
        const currentSpeed = this.game.physicalVehicle.xzSpeed
        
        const pathStatus = this.pathFollower.update(
            currentPosition2,
            currentYaw,
            currentSpeed,
            this.game.ticker.delta
        )
        
        if(!pathStatus.isFollowing)
        {
            this.accelerating = 0
            this.steering = 0
            this.boosting = 0
            this.braking = 0
            return
        }
        
        if(pathStatus.isWaiting)
        {
            this.accelerating = 0
            this.steering = 0
            this.boosting = 0
            this.braking = 1
            
            this.events.trigger('waiting', [ pathStatus.waitRemaining ])
            return
        }
        
        const controllerOutput = this.drivingController.update(
            currentYaw,
            currentSpeed / 100,
            pathStatus.targetYaw,
            pathStatus.targetSpeed,
            this.game.ticker.delta
        )
        
        this.accelerating = controllerOutput.accelerating
        this.steering = controllerOutput.steering
        this.boosting = controllerOutput.boosting
        this.braking = controllerOutput.braking
    }

    goToPoint(pointData)
    {
        const simplePath = {
            name: 'goto_' + Date.now(),
            mode: Path.MODE_ONCE,
            defaultSpeed: 0.8,
            points: [
                {
                    name: 'current',
                    position: this.position.clone(),
                    rotation: this.rotationY
                },
                pointData
            ]
        }
        
        this.setPath(simplePath, 1)
        this.startPath()
        
        this.events.trigger('goToStart', [ pointData ])
        
        return simplePath
    }

    setSpeed(speed)
    {
        this.drivingController.setMaxSpeed(speed)
        this.events.trigger('speedChanged', [ speed ])
    }

    setSteeringSensitivity(sensitivity)
    {
        this.drivingController.steeringSensitivity = clamp(sensitivity, 0.5, 5)
    }

    getStatus()
    {
        return {
            isAI: true,
            isActive: this.isActive,
            isPaused: this.isPaused,
            currentPath: this.currentPath,
            pathMode: this.pathMode,
            drivingState: this.drivingController.state,
            pathFollower: this.pathFollower.getStatus(),
            controller: this.drivingController.getStatus(),
            position: this.position.clone(),
            rotationY: this.rotationY,
            speed: this.game.physicalVehicle.xzSpeed
        }
    }

    toggleActive()
    {
        if(this.isActive)
        {
            this.deactivate()
        }
        else
        {
            this.activate()
        }
        
        return this.isActive
    }
}
