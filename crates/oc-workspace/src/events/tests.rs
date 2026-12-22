use super::*;

fn done(n: usize) -> ReliableEvent {
    ReliableEvent::JobFinished {
        job_id: n.to_string(),
    }
}

#[tokio::test]
async fn reliable_writer_waits_and_fifo_is_lossless() {
    let (host, mut events) = WorkspaceHandle::new();
    for n in 0..RELIABLE_CAPACITY {
        host.try_send_reliable(done(n)).unwrap();
    }
    assert_eq!(host.try_send_reliable(done(999)), Err(SendError::Full));
    let writer = tokio::spawn(async move { host.send_reliable(done(RELIABLE_CAPACITY)).await });
    tokio::task::yield_now().await;
    assert!(!writer.is_finished());
    let batch = events.next_batch().await.unwrap();
    assert_eq!(
        batch,
        (0..RELIABLE_CAPACITY)
            .map(|n| EventEnvelope::Reliable(done(n)))
            .collect::<Vec<_>>()
    );
    assert_eq!(writer.await.unwrap(), Ok(()));
    assert_eq!(
        events.next_batch().await.unwrap(),
        [EventEnvelope::Reliable(done(RELIABLE_CAPACITY))]
    );
}

#[tokio::test(start_paused = true)]
async fn paths_batch_at_120ms_upgrade_and_signal_overflow() {
    let (host, mut events) = WorkspaceHandle::new();
    host.publish_path(".git/index".into(), PathChangeKind::Structure)
        .unwrap();
    let package = PathBuf::from(".opencard/packages/registry.json");
    host.publish_path(package.clone(), PathChangeKind::Content)
        .unwrap();
    host.publish_path(package.clone(), PathChangeKind::Structure)
        .unwrap();
    host.publish_path(package.clone(), PathChangeKind::Content)
        .unwrap();
    for n in 0..PATH_CAPACITY {
        host.publish_path(format!("card/{n}").into(), PathChangeKind::Content)
            .unwrap();
    }
    let start = Instant::now();
    assert!(
        tokio::time::timeout(Duration::from_millis(119), events.next_batch())
            .await
            .is_err()
    );
    let batch = events.next_batch().await.unwrap();
    assert_eq!(start.elapsed(), PATH_WINDOW);
    let [EventEnvelope::PathBatch(paths)] = batch.as_slice() else {
        panic!("{batch:?}")
    };
    assert_eq!(paths.changes.len(), PATH_CAPACITY);
    assert_eq!(paths.changes[&package], PathChangeKind::Structure);
    assert!(
        !paths
            .changes
            .contains_key(std::path::Path::new(".git/index"))
    );
    assert!(paths.needs_full_rescan);
    host.publish_path("next".into(), PathChangeKind::Content)
        .unwrap();
    let batch = events.next_batch().await.unwrap();
    assert!(matches!(&batch[..], [EventEnvelope::PathBatch(paths)] if !paths.needs_full_rescan));
}

#[tokio::test]
async fn progress_replaces_by_job_and_caps_distinct_jobs() {
    let (host, mut events) = WorkspaceHandle::new();
    let progress = |n: usize, completed| LatestProgress {
        job_id: n.to_string(),
        completed,
        total: 10,
    };
    for n in 0..PROGRESS_CAPACITY {
        host.publish_progress(progress(n, 0)).unwrap();
    }
    assert_eq!(
        host.publish_progress(progress(PROGRESS_CAPACITY, 0)),
        Err(SendError::Full)
    );
    host.publish_progress(progress(3, 5)).unwrap();
    let batch = events.next_batch().await.unwrap();
    assert_eq!(batch.len(), PROGRESS_CAPACITY);
    assert!(batch.contains(&EventEnvelope::LatestProgress(progress(3, 5))));
    assert!(!batch.contains(&EventEnvelope::LatestProgress(progress(3, 0))));
}

#[tokio::test]
async fn close_unblocks_writers_and_flushes_all_lanes() {
    let (host, mut events) = WorkspaceHandle::new();
    for n in 0..RELIABLE_CAPACITY {
        host.try_send_reliable(done(n)).unwrap();
    }
    let blocked = host.clone();
    let writer = tokio::spawn(async move { blocked.send_reliable(done(999)).await });
    tokio::task::yield_now().await;
    assert!(!writer.is_finished());
    host.publish_path("path".into(), PathChangeKind::Content)
        .unwrap();
    host.publish_progress(LatestProgress {
        job_id: "a".into(),
        completed: 2,
        total: 3,
    })
    .unwrap();
    host.close();
    host.close();
    assert_eq!(writer.await.unwrap(), Err(SendError::Closed));
    assert_eq!(
        events.next_batch().await.unwrap().len(),
        RELIABLE_CAPACITY + 2
    );
    assert_eq!(events.next_batch().await, None);
}
