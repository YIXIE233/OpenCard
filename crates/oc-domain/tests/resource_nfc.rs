use oc_domain::project::reference_syntax_is_valid;

#[test]
fn resource_references_require_nfc_but_do_not_rewrite_disk_paths() {
    for prefix in ["", "/", "#", "author/pkg@1.0.0#"] {
        assert!(reference_syntax_is_valid(&format!("{prefix}Café/中文.png")));
        assert!(!reference_syntax_is_valid(&format!("{prefix}Cafe\u{301}/中文.png")));
        assert!(!reference_syntax_is_valid(&format!("{prefix}images/\u{1100}\u{1161}.png")));
    }
}
