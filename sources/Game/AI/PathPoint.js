import * as THREE from 'three/webgpu'

export class PathPoint
{
    constructor(options = {})
    {
        this.name = options.name ?? 'unnamed'
        
        this.position = options.position ?? new THREE.Vector3()
        if(!(this.position instanceof THREE.Vector3))
        {
            this.position = new THREE.Vector3(
                this.position.x ?? 0,
                this.position.y ?? 0,
                this.position.z ?? 0
            )
        }

        this.rotation = options.rotation ?? 0
        
        this.stayDuration = options.stayDuration ?? 0
        
        this.speedMultiplier = options.speedMultiplier ?? 1
        
        this.narration = options.narration ?? null
        
        this.reachThreshold = options.reachThreshold ?? 5
        
        this.userData = options.userData ?? {}
    }

    get position2()
    {
        return new THREE.Vector2(this.position.x, this.position.z)
    }

    distanceTo(other)
    {
        if(other instanceof PathPoint)
        {
            return this.position.distanceTo(other.position)
        }
        else if(other instanceof THREE.Vector3)
        {
            return this.position.distanceTo(other)
        }
        else if(other instanceof THREE.Vector2)
        {
            return Math.hypot(this.position.x - other.x, this.position.z - other.y)
        }
        return Infinity
    }

    distance2To(other)
    {
        if(other instanceof PathPoint)
        {
            return Math.hypot(
                this.position.x - other.position.x,
                this.position.z - other.position.z
            )
        }
        else if(other instanceof THREE.Vector3)
        {
            return Math.hypot(this.position.x - other.x, this.position.z - other.z)
        }
        else if(other instanceof THREE.Vector2)
        {
            return Math.hypot(this.position.x - other.x, this.position.z - other.y)
        }
        return Infinity
    }

    clone()
    {
        return new PathPoint({
            name: this.name,
            position: this.position.clone(),
            rotation: this.rotation,
            stayDuration: this.stayDuration,
            speedMultiplier: this.speedMultiplier,
            narration: this.narration,
            reachThreshold: this.reachThreshold,
            userData: { ...this.userData }
        })
    }

    static fromRespawn(respawn)
    {
        return new PathPoint({
            name: respawn.name,
            position: respawn.position.clone(),
            rotation: respawn.rotation,
            narration: `This is the ${respawn.name} area.`
        })
    }
}
