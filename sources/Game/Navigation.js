import * as THREE from 'three/webgpu'
import { Game } from './Game.js'
import { Events } from './Events.js'
import { clamp, lerp, smallestAngle } from './utilities/maths.js'

const PLAYER_STATE_DEFAULT = 1
const PLAYER_STATE_AI = 3

export class Navigation
{
    static STATE_IDLE = 0
    static STATE_NAVIGATING = 1
    static STATE_ARRIVED = 2
    static STATE_BLOCKED = 3
    static STATE_RECOVERY = 4

    static RECOVERY_PHASE_IDLE = 0
    static RECOVERY_PHASE_BACKWARD = 1
    static RECOVERY_PHASE_FORWARD = 2
    static RECOVERY_PHASE_TURN = 3

    constructor()
    {
        this.game = Game.getInstance()
        this.events = new Events()

        this.state = Navigation.STATE_IDLE
        this.target = null
        this.path = []
        this.currentPathIndex = 0

        this.control = {
            accelerating: 0,
            steering: 0,
            boosting: 0,
            braking: 0
        }

        this.obstacle = {
            distance: Infinity,
            detected: false,
            side: 0
        }

        this.stuck = {
            detected: false,
            timer: 0,
            lastPosition: new THREE.Vector3(),
            lastDistance: Infinity,
            positionCheckTimer: 0,
            noProgressTimer: 0
        }

        this.recovery = {
            phase: Navigation.RECOVERY_PHASE_IDLE,
            phaseTimer: 0,
            phaseDuration: 0,
            attemptCount: 0,
            maxAttempts: 3,
            steeringDirection: 1,
            wasStuck: false
        }

        this.config = {
            arrivalDistance: 2,
            lookAheadDistance: 8,
            maxSpeed: 6,
            maxSteering: 0.8,
            raycastDistance: 15,
            raycastAngle: 0.5,
            avoidanceStrength: 2,
            slowdownDistance: 10,
            stuckCheckInterval: 1.0,
            stuckMinDistance: 0.5,
            stuckMaxTime: 3.0,
            noProgressMaxTime: 5.0,
            recoveryBackwardDuration: 1.5,
            recoveryForwardDuration: 1.0,
            recoveryTurnDuration: 0.8,
            recoveryBackwardSpeed: 0.6,
            recoveryForwardSpeed: 0.8,
            recoverySteeringAmount: 0.8
        }

        this.setDebug()
        this.setInputs()

        this.game.ticker.events.on('tick', () =>
        {
            this.update()
        }, 0.5)
    }

    setDebug()
    {
        if(!this.game.debug.active)
            return

        this.debugPanel = this.game.debug.panel.addFolder({
            title: '🧭 Navigation',
            expanded: false,
        })

        this.debugPanel.addBinding(this.config, 'arrivalDistance', { min: 0.5, max: 10, step: 0.1 })
        this.debugPanel.addBinding(this.config, 'lookAheadDistance', { min: 2, max: 20, step: 1 })
        this.debugPanel.addBinding(this.config, 'maxSpeed', { min: 2, max: 15, step: 0.5 })
        this.debugPanel.addBinding(this.config, 'maxSteering', { min: 0.1, max: 1, step: 0.1 })
        this.debugPanel.addBinding(this.config, 'raycastDistance', { min: 5, max: 30, step: 1 })
        this.debugPanel.addBinding(this.config, 'raycastAngle', { min: 0.1, max: Math.PI / 2, step: 0.1 })

        this.debugStuck = this.debugPanel.addFolder({
            title: 'Stuck Detection',
            expanded: false,
        })
        this.debugStuck.addBinding(this.config, 'stuckCheckInterval', { min: 0.2, max: 2.0, step: 0.1 })
        this.debugStuck.addBinding(this.config, 'stuckMinDistance', { min: 0.1, max: 2.0, step: 0.1 })
        this.debugStuck.addBinding(this.config, 'stuckMaxTime', { min: 1.0, max: 10.0, step: 0.5 })
        this.debugStuck.addBinding(this.config, 'noProgressMaxTime', { min: 2.0, max: 15.0, step: 0.5 })

        this.debugRecovery = this.debugPanel.addFolder({
            title: 'Recovery',
            expanded: false,
        })
        this.debugRecovery.addBinding(this.config, 'recoveryBackwardDuration', { min: 0.5, max: 3.0, step: 0.1 })
        this.debugRecovery.addBinding(this.config, 'recoveryForwardDuration', { min: 0.3, max: 2.0, step: 0.1 })
        this.debugRecovery.addBinding(this.config, 'recoveryTurnDuration', { min: 0.3, max: 2.0, step: 0.1 })
        this.debugRecovery.addBinding(this.config, 'maxAttempts', { min: 1, max: 5, step: 1 })
    }

    setInputs()
    {
        this.game.inputs.addActions([
            { name: 'cancelNavigation', categories: [ 'wandering', 'racing' ], keys: [ 'Keyboard.Escape', 'Gamepad.select' ] },
        ])

        this.game.inputs.events.on('cancelNavigation', (action) =>
        {
            if(action.active && (this.state === Navigation.STATE_NAVIGATING || this.state === Navigation.STATE_RECOVERY))
            {
                this.cancel()
            }
        })
    }

    setTarget(position, path = null)
    {
        if(position instanceof THREE.Vector3)
        {
            this.target = {
                position: position.clone(),
                name: null
            }
        }
        else if(typeof position === 'string')
        {
            const respawn = this.game.respawns.getByName(position)
            if(respawn)
            {
                this.target = {
                    position: respawn.position.clone(),
                    name: position
                }
            }
            else
            {
                console.warn(`[Navigation] Could not find respawn: ${position}`)
                return
            }
        }

        this.path = path || [ this.target.position.clone() ]
        this.currentPathIndex = 0
        
        this.resetStuckDetection()
        this.resetRecovery()

        this.state = Navigation.STATE_NAVIGATING
        this.game.player.state = PLAYER_STATE_AI

        this.events.trigger('start', { target: this.target })
        
        console.log(`[Navigation] Starting navigation to: ${this.target.name || 'custom point'}`)
    }

    resetStuckDetection()
    {
        this.stuck.detected = false
        this.stuck.timer = 0
        this.stuck.positionCheckTimer = 0
        this.stuck.noProgressTimer = 0
        this.stuck.lastPosition.copy(this.game.player.position)
        this.stuck.lastDistance = Infinity
    }

    resetRecovery()
    {
        this.recovery.phase = Navigation.RECOVERY_PHASE_IDLE
        this.recovery.phaseTimer = 0
        this.recovery.attemptCount = 0
        this.recovery.wasStuck = false
    }

    cancel()
    {
        this.state = Navigation.STATE_IDLE
        this.target = null
        this.path = []
        this.currentPathIndex = 0
        this.game.player.state = PLAYER_STATE_DEFAULT

        this.control = {
            accelerating: 0,
            steering: 0,
            boosting: 0,
            braking: 0
        }

        this.resetStuckDetection()
        this.resetRecovery()

        this.events.trigger('cancel')
        console.log('[Navigation] Navigation cancelled')
    }

    update()
    {
        if(this.state === Navigation.STATE_IDLE || this.state === Navigation.STATE_ARRIVED)
            return

        const playerPos = this.game.player.position
        const vehicle = this.game.physicalVehicle

        if(!this.target)
            return

        const distanceToTarget = Math.hypot(
            playerPos.x - this.target.position.x,
            playerPos.z - this.target.position.z
        )

        if(distanceToTarget < this.config.arrivalDistance)
        {
            this.onArrived()
            return
        }

        if(this.state === Navigation.STATE_RECOVERY)
        {
            this.updateRecovery()
            return
        }

        this.checkObstacles()
        this.checkStuck(distanceToTarget)

        if(this.stuck.detected)
        {
            if(!this.recovery.wasStuck)
            {
                this.recovery.wasStuck = true
                this.events.trigger('stuck')
                console.log('[Navigation] Stuck detected, starting recovery...')
            }

            if(this.recovery.attemptCount >= this.config.maxAttempts)
            {
                this.onBlocked()
                return
            }

            this.startRecovery()
            return
        }

        this.calculateControl(distanceToTarget)
        this.applyControl()
    }

    checkStuck(distanceToTarget)
    {
        const playerPos = this.game.player.position
        const vehicle = this.game.physicalVehicle
        const deltaTime = this.game.ticker.deltaScaled

        this.stuck.positionCheckTimer += deltaTime

        if(this.stuck.positionCheckTimer >= this.config.stuckCheckInterval)
        {
            this.stuck.positionCheckTimer = 0

            const distanceMoved = this.stuck.lastPosition.distanceTo(playerPos)

            if(distanceMoved < this.config.stuckMinDistance && vehicle.xzSpeed < 1.0)
            {
                this.stuck.timer += this.config.stuckCheckInterval
            }
            else
            {
                this.stuck.timer = 0
                this.stuck.lastPosition.copy(playerPos)
            }

            if(distanceToTarget >= this.stuck.lastDistance - 0.1)
            {
                this.stuck.noProgressTimer += this.config.stuckCheckInterval
            }
            else
            {
                this.stuck.noProgressTimer = 0
            }
            this.stuck.lastDistance = distanceToTarget
        }

        this.stuck.detected = (
            this.stuck.timer >= this.config.stuckMaxTime ||
            this.stuck.noProgressTimer >= this.config.noProgressMaxTime
        )
    }

    startRecovery()
    {
        this.state = Navigation.STATE_RECOVERY
        this.recovery.attemptCount++
        
        const vehicle = this.game.physicalVehicle
        
        this.recovery.steeringDirection = Math.random() > 0.5 ? 1 : -1
        
        if(this.obstacle.detected && this.obstacle.side !== 0)
        {
            this.recovery.steeringDirection = this.obstacle.side > 0 ? -1 : 1
        }

        this.recovery.phase = Navigation.RECOVERY_PHASE_BACKWARD
        this.recovery.phaseTimer = 0
        this.recovery.phaseDuration = this.config.recoveryBackwardDuration

        console.log(`[Navigation] Recovery attempt ${this.recovery.attemptCount}/${this.config.maxAttempts}`)
    }

    updateRecovery()
    {
        const deltaTime = this.game.ticker.deltaScaled
        this.recovery.phaseTimer += deltaTime

        this.control = {
            accelerating: 0,
            steering: 0,
            boosting: 0,
            braking: 0
        }

        switch(this.recovery.phase)
        {
            case Navigation.RECOVERY_PHASE_BACKWARD:
                this.control.accelerating = -this.config.recoveryBackwardSpeed
                this.control.steering = this.recovery.steeringDirection * this.config.recoverySteeringAmount * 0.5
                break

            case Navigation.RECOVERY_PHASE_FORWARD:
                this.control.accelerating = this.config.recoveryForwardSpeed
                this.control.steering = -this.recovery.steeringDirection * this.config.recoverySteeringAmount
                break

            case Navigation.RECOVERY_PHASE_TURN:
                this.control.accelerating = this.config.recoveryForwardSpeed * 0.3
                this.control.steering = -this.recovery.steeringDirection * this.config.recoverySteeringAmount
                break
        }

        this.applyControl()

        if(this.recovery.phaseTimer >= this.recovery.phaseDuration)
        {
            this.nextRecoveryPhase()
        }
    }

    nextRecoveryPhase()
    {
        this.recovery.phaseTimer = 0

        switch(this.recovery.phase)
        {
            case Navigation.RECOVERY_PHASE_BACKWARD:
                this.recovery.phase = Navigation.RECOVERY_PHASE_FORWARD
                this.recovery.phaseDuration = this.config.recoveryForwardDuration
                break

            case Navigation.RECOVERY_PHASE_FORWARD:
                this.recovery.phase = Navigation.RECOVERY_PHASE_TURN
                this.recovery.phaseDuration = this.config.recoveryTurnDuration
                break

            case Navigation.RECOVERY_PHASE_TURN:
                this.endRecovery()
                break
        }
    }

    endRecovery()
    {
        this.resetStuckDetection()
        this.recovery.phase = Navigation.RECOVERY_PHASE_IDLE
        this.state = Navigation.STATE_NAVIGATING

        this.events.trigger('recovered')
        console.log('[Navigation] Recovery complete, resuming navigation')
    }

    onBlocked()
    {
        this.state = Navigation.STATE_BLOCKED
        this.game.player.state = PLAYER_STATE_DEFAULT

        this.control = {
            accelerating: 0,
            steering: 0,
            boosting: 0,
            braking: 1
        }

        this.events.trigger('blocked')
        console.log('[Navigation] Navigation blocked - unable to reach destination')

        setTimeout(() =>
        {
            this.control.braking = 0
            this.state = Navigation.STATE_IDLE
        }, 500)
    }

    checkObstacles()
    {
        const vehicle = this.game.physicalVehicle

        if(!vehicle || !vehicle.position)
        {
            console.warn('[Navigation] Vehicle or vehicle.position not available')
            return
        }

        if(typeof vehicle.yRotation === 'undefined')
        {
            console.warn('[Navigation] vehicle.yRotation not available')
            return
        }

        const origin = vehicle.position.clone()
        origin.y = 1

        this.obstacle.detected = false
        this.obstacle.distance = Infinity
        this.obstacle.side = 0

        const rayCastCount = 7
        const rayAngles = [
            0,
            -this.config.raycastAngle * 0.5,
            this.config.raycastAngle * 0.5,
            -this.config.raycastAngle,
            this.config.raycastAngle,
            -this.config.raycastAngle * 1.5,
            this.config.raycastAngle * 1.5
        ]

        for(let i = 0; i < rayCastCount; i++)
        {
            const angle = vehicle.yRotation + rayAngles[i]
            const direction = new THREE.Vector3(
                Math.cos(angle),
                0,
                Math.sin(angle)
            )

            const hit = this.raycast(
                origin,
                direction,
                this.config.raycastDistance
            )

            if(hit)
            {
                this.obstacle.detected = true
                if(hit.distance < this.obstacle.distance)
                {
                    this.obstacle.distance = hit.distance
                    this.obstacle.side = rayAngles[i]
                }
            }
        }
    }

    raycast(origin, direction, maxDistance)
    {
        if(!this.game.physics || !this.game.physics.world)
        {
            console.warn('[Navigation] Physics world not available')
            return null
        }

        if(!origin || typeof origin.x === 'undefined' || typeof origin.y === 'undefined' || typeof origin.z === 'undefined')
        {
            console.warn('[Navigation] Invalid origin for raycast', origin)
            return null
        }

        if(!direction || typeof direction.x === 'undefined' || typeof direction.y === 'undefined' || typeof direction.z === 'undefined')
        {
            console.warn('[Navigation] Invalid direction for raycast', direction)
            return null
        }

        const chassisBody = this.game.physicalVehicle?.chassis?.physical?.body

        const originRaw = { x: origin.x, y: origin.y, z: origin.z }
        const directionRaw = { x: direction.x, y: direction.y, z: direction.z }

        const hit = {}
        let hasHit = false

        try
        {
            const filter = (collider) =>
            {
                if(chassisBody && collider.parent() === chassisBody)
                    return false

                return true
            }

            const toi = this.game.physics.world.castRay(
                originRaw,
                directionRaw,
                maxDistance,
                true,
                undefined,
                undefined,
                filter
            )

            if(toi !== null && toi > 0.1 && toi < maxDistance)
            {
                hit.toi = toi
                hit.distance = toi
                hasHit = true
            }
        }
        catch(error)
        {
            console.warn('[Navigation] Raycast error:', error)
            return null
        }

        return hasHit ? hit : null
    }

    calculateControl(distanceToTarget)
    {
        const playerPos = this.game.player.position
        const vehicle = this.game.physicalVehicle

        this.control = {
            accelerating: 0,
            steering: 0,
            boosting: 0,
            braking: 0
        }

        const targetPos = this.target.position
        const toTarget = new THREE.Vector2(
            targetPos.x - playerPos.x,
            targetPos.z - playerPos.z
        )

        const targetAngle = Math.atan2(toTarget.y, toTarget.x)
        const currentAngle = vehicle.yRotation
        const angleDiff = smallestAngle(targetAngle, currentAngle)

        let targetSteering = -angleDiff / Math.PI
        targetSteering = clamp(targetSteering, -1, 1) * this.config.maxSteering

        const lookAheadDistance = Math.min(this.config.lookAheadDistance, distanceToTarget * 0.5)
        const lookAheadPoint = new THREE.Vector2(
            playerPos.x + Math.cos(currentAngle) * lookAheadDistance,
            playerPos.z + Math.sin(currentAngle) * lookAheadDistance
        )

        const toLookAhead = new THREE.Vector2(
            targetPos.x - lookAheadPoint.x,
            targetPos.z - lookAheadPoint.y
        )

        const lookAheadAngle = Math.atan2(toLookAhead.y, toLookAhead.x)
        const lookAheadAngleDiff = smallestAngle(lookAheadAngle, currentAngle)

        let finalSteering = -lookAheadAngleDiff / Math.PI
        finalSteering = clamp(finalSteering, -1, 1)

        if(this.obstacle.detected)
        {
            const distanceFactor = 1 - (this.obstacle.distance / this.config.raycastDistance)
            const avoidanceSteering = -this.obstacle.side * this.config.avoidanceStrength * distanceFactor

            finalSteering = lerp(finalSteering, avoidanceSteering, distanceFactor * 0.7)

            if(this.obstacle.distance < 3)
            {
                this.control.braking = 1
                this.control.accelerating = 0
            }
        }

        this.control.steering = clamp(finalSteering, -1, 1)

        if(!this.control.braking)
        {
            const speedFactor = vehicle.xzSpeed / this.config.maxSpeed
            if(vehicle.xzSpeed < this.config.maxSpeed)
            {
                this.control.accelerating = Math.min(1, (1 - speedFactor) * 1.5)
            }
            else
            {
                this.control.accelerating = 0
            }
        }

        if(distanceToTarget < this.config.slowdownDistance)
        {
            const slowdownFactor = distanceToTarget / this.config.slowdownDistance
            this.control.accelerating *= slowdownFactor

            if(distanceToTarget < this.config.arrivalDistance * 2)
            {
                this.control.braking = 1
                this.control.accelerating = 0
            }
        }
    }

    applyControl()
    {
        const player = this.game.player

        player.accelerating = this.control.accelerating
        player.steering = this.control.steering
        player.boosting = this.control.boosting
        player.braking = this.control.braking
    }

    onArrived()
    {
        this.state = Navigation.STATE_ARRIVED
        this.game.player.state = PLAYER_STATE_DEFAULT

        this.control = {
            accelerating: 0,
            steering: 0,
            boosting: 0,
            braking: 1
        }

        this.resetStuckDetection()
        this.resetRecovery()

        setTimeout(() =>
        {
            this.state = Navigation.STATE_IDLE
            this.control.braking = 0
        }, 500)

        this.events.trigger('arrived', { target: this.target })
        console.log(`[Navigation] Arrived at: ${this.target.name || 'custom point'}`)
    }

    mapToWorld(mapX, mapY)
    {
        const size = this.game.terrain.size
        const x = (mapX - 0.5) * size
        const z = (mapY - 0.5) * size

        return new THREE.Vector3(x, 0, z)
    }

    worldToMap(worldPos)
    {
        const size = this.game.terrain.size
        const x = (worldPos.x / size) + 0.5
        const y = (worldPos.z / size) + 0.5

        return { x, y }
    }
}
